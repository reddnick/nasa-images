import { ListRange } from '@angular/cdk/collections';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
    afterNextRender,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { DEFAULT_SEARCH_CONFIG } from '../../../../core/config/search-config.token';
import { SearchResult } from '../../data/search.models';
import { Tail } from '../../state/search.reducer';
import { ListTailComponent } from '../list-tail/list-tail.component';
import { ResultRowComponent } from '../result-row/result-row.component';

import { VirtualRowDirective } from './virtual-row.directive';
import { VirtualRowsDirective } from './virtual-rows.directive';

const ROW_ID_PREFIX = 'result-';

/** FR-009: ask for the next batch once the last *visible* row is within `prefetchRows` of the last loaded row. */
export function shouldLoadMore(lastVisibleIndex: number, loaded: number, prefetchRows: number): boolean {
    return loaded > 0 && loaded - 1 - lastVisibleIndex <= prefetchRows;
}

/**
 * The virtual result list (FR-013): a CDK viewport with fixed-height rows,
 * the listbox keyboard model with `aria-activedescendant` so recycling row
 * nodes never loses focus (FR-024), click and Enter activation (FR-023),
 * and the prefetch request for the next batch (FR-009). Presentational:
 * the page dispatches.
 */
@Component({
    selector: 'app-result-list',
    imports: [ScrollingModule, ResultRowComponent, ListTailComponent, VirtualRowsDirective, VirtualRowDirective],
    templateUrl: './result-list.component.html',
    styleUrl: './result-list.component.scss',
})
export class ResultListComponent {
    readonly results = input.required<readonly SearchResult[]>();
    readonly counts = input.required<{ loaded: number; total: number } | null>();
    readonly tail = input.required<Tail>();
    readonly prefetchRows = input(DEFAULT_SEARCH_CONFIG.prefetchRows);
    readonly rowHeight = input(88);
    /** FR-021: where the user was when they left. */
    readonly initialScrollIndex = input(0);
    /** PWA FR-011: saved thumbnails — asset URL → object URL. */
    readonly savedThumbnails = input<Readonly<Record<string, string>>>({});
    /** PWA FR-012: the device reports itself offline. */
    readonly offline = input(false);

    readonly loadMore = output<void>();
    readonly activate = output<string>();
    readonly retryTail = output<void>();
    readonly scrollIndex = output<number>();
    readonly escape = output<void>();
    /** PWA FR-011: a row's network thumbnail was shown on screen. */
    readonly thumbnailShown = output<string>();

    private readonly viewport = viewChild(CdkVirtualScrollViewport);
    private readonly destroyRef = inject(DestroyRef);
    /** One request per loaded length — a rendered-range echo must not ask twice. */
    private lastRequestedAt = -1;

    /** FR-013: the CDK's rendered range, which places the rows (`VirtualRowsDirective`). */
    protected readonly renderedRange = signal<ListRange>({ start: 0, end: 0 });
    protected readonly activeIndex = signal(-1);
    /** PWA FR-011: each row's saved thumbnail by result id — derived here, not in the template. */
    protected readonly savedSources = computed((): Readonly<Record<string, string | null>> => {
        const saved = this.savedThumbnails();
        return Object.fromEntries(
            this.results().map(result => [
                result.id,
                result.thumbnailUrl === null ? null : (saved[result.thumbnailUrl] ?? null),
            ]),
        );
    });
    protected readonly activeResultId = computed(() => this.results()[this.activeIndex()]?.id ?? null);
    protected readonly activeDescendant = computed(() => {
        const id = this.activeResultId();
        return id === null ? null : ROW_ID_PREFIX + id;
    });

    constructor() {
        afterNextRender(() => {
            const viewport = this.viewport();
            if (!viewport) return;
            if (this.initialScrollIndex() > 0) viewport.scrollToIndex(this.initialScrollIndex());
            // The first range was set before this hook ran, so start from it.
            this.renderedRange.set(viewport.getRenderedRange());
            viewport.renderedRangeStream.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(range => {
                this.renderedRange.set(range);
                this.checkPrefetch();
            });
            this.checkPrefetch();
        });
        // New rows or a tail back to idle without a scroll (a short list) must be checked too.
        effect(() => {
            this.results();
            const tail = this.tail();
            untracked(() => {
                // PWA FR-009 (QA 2026-12-06 BUG 7): the batch asked for at this length never came — it needed the
                // connection, or failed — so once the tail is idle again it is asked for again.
                if (tail.kind === 'needs-connection' || tail.kind === 'error') this.lastRequestedAt = -1;
                this.checkPrefetch();
            });
        });
    }

    /** Called by the page when Escape returns from the list, or to focus without moving the active row. */
    focus(): void {
        this.viewport()?.elementRef.nativeElement.focus();
    }

    /** FR-024: Arrow Down from the field lands on the first row, not merely on the list (QA bug, 2026-12-03). */
    enterFromField(): void {
        this.focus();
        if (this.activeIndex() < 0 && this.results().length > 0) this.moveTo(0);
    }

    protected trackById(_index: number, result: SearchResult): string {
        return result.id;
    }

    /** Clicks are delegated: rows are recycled, the listbox is not. */
    protected onClick(event: Event): void {
        if (!(event.target instanceof Element)) return;
        const option = event.target.closest('[role="option"]');
        if (!option || !option.id.startsWith(ROW_ID_PREFIX)) return;
        const id = option.id.slice(ROW_ID_PREFIX.length);
        // The clicked row becomes the active one, so focus returns to it when the viewer closes (QA, 2026-12-03).
        const index = this.results().findIndex(result => result.id === id);
        if (index >= 0) this.activeIndex.set(index);
        this.activate.emit(id);
    }

    protected onScrolledIndex(index: number): void {
        this.scrollIndex.emit(index);
        this.checkPrefetch();
    }

    protected onKeydown(event: KeyboardEvent): void {
        const last = this.results().length - 1;
        switch (event.key) {
            case 'ArrowDown':
                this.moveTo(Math.min(this.activeIndex() + 1, last));
                break;
            case 'ArrowUp':
                this.moveTo(Math.max(this.activeIndex() - 1, 0));
                break;
            case 'Home':
                this.moveTo(0);
                break;
            case 'End':
                this.moveTo(last);
                break;
            case 'Enter':
            case ' ': {
                const id = this.activeResultId();
                if (id !== null) this.activate.emit(id);
                break;
            }
            case 'Escape':
                this.escape.emit();
                break;
            default:
                return;
        }
        event.preventDefault();
    }

    private moveTo(index: number): void {
        if (index < 0 || index >= this.results().length) return;
        this.activeIndex.set(index);
        const viewport = this.viewport();
        if (!viewport) return;
        const range = viewport.getRenderedRange();
        if (index < range.start || index >= range.end) viewport.scrollToIndex(index);
    }

    /** The last row whose top is inside the viewport — measured, not the rendered buffer. */
    private lastVisibleIndex(viewport: CdkVirtualScrollViewport): number {
        const bottom = viewport.measureScrollOffset() + viewport.getViewportSize();
        return Math.max(0, Math.ceil(bottom / this.rowHeight()) - 1);
    }

    private checkPrefetch(): void {
        const viewport = this.viewport();
        if (!viewport) return;
        const loaded = this.results().length;
        if (this.tail().kind !== 'idle' || this.lastRequestedAt === loaded) return;
        if (shouldLoadMore(this.lastVisibleIndex(viewport), loaded, this.prefetchRows())) {
            this.lastRequestedAt = loaded;
            this.loadMore.emit();
        }
    }
}
