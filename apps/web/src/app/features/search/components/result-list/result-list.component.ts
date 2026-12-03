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

import { SearchResult } from '../../data/search.models';
import { Tail } from '../../state/search.reducer';
import { ListTailComponent } from '../list-tail/list-tail.component';
import { ResultRowComponent } from '../result-row/result-row.component';

const ROW_ID_PREFIX = 'result-';

/** FR-009: ask for the next batch once the rendered window reaches `prefetchRows` before the loaded end. */
export function shouldLoadMore(range: ListRange, loaded: number, prefetchRows: number): boolean {
    return loaded > 0 && range.end >= loaded - prefetchRows;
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
    imports: [ScrollingModule, ResultRowComponent, ListTailComponent],
    templateUrl: './result-list.component.html',
    styleUrl: './result-list.component.scss',
})
export class ResultListComponent {
    readonly results = input.required<readonly SearchResult[]>();
    readonly counts = input.required<{ loaded: number; total: number } | null>();
    readonly tail = input.required<Tail>();
    readonly prefetchRows = input(10);
    readonly rowHeight = input(88);
    /** FR-021: where the user was when they left. */
    readonly initialScrollIndex = input(0);

    readonly loadMore = output<void>();
    readonly activate = output<string>();
    readonly retryTail = output<void>();
    readonly scrollIndex = output<number>();
    readonly escape = output<void>();

    private readonly viewport = viewChild(CdkVirtualScrollViewport);
    private readonly destroyRef = inject(DestroyRef);
    /** One request per loaded length — a rendered-range echo must not ask twice. */
    private lastRequestedAt = -1;

    protected readonly activeIndex = signal(-1);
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
            viewport.renderedRangeStream
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(range => this.checkPrefetch(range));
            this.checkPrefetch(viewport.getRenderedRange());
        });
        // New rows or a tail back to idle without a range change (a short list) must be checked too.
        effect(() => {
            this.results();
            this.tail();
            const viewport = untracked(this.viewport);
            if (viewport) this.checkPrefetch(viewport.getRenderedRange());
        });
    }

    /** Called by the page when Arrow Down leaves the search field (FR-024). */
    focus(): void {
        this.viewport()?.elementRef.nativeElement.focus();
    }

    protected trackById(_index: number, result: SearchResult): string {
        return result.id;
    }

    /** Clicks are delegated: rows are recycled, the listbox is not. */
    protected onClick(event: Event): void {
        if (!(event.target instanceof Element)) return;
        const option = event.target.closest('[role="option"]');
        if (!option || !option.id.startsWith(ROW_ID_PREFIX)) return;
        this.activate.emit(option.id.slice(ROW_ID_PREFIX.length));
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

    private checkPrefetch(range: ListRange): void {
        const loaded = this.results().length;
        if (this.tail().kind !== 'idle' || this.lastRequestedAt === loaded) return;
        if (shouldLoadMore(range, loaded, this.prefetchRows())) {
            this.lastRequestedAt = loaded;
            this.loadMore.emit();
        }
    }
}
