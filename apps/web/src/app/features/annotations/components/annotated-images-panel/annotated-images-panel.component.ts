import { ListRange } from '@angular/cdk/collections';
import { CdkConnectedOverlay, ConnectedPosition, FlexibleConnectedPositionStrategyOrigin } from '@angular/cdk/overlay';
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling';
import {
    afterNextRender,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';

import { DEFAULT_ANNOTATED_IMAGES_CONFIG } from '../../../../core/config/annotated-images-config.token';
import { ANNOTATED_IMAGES_PANEL_ID, AnnotatedImageItem, ImagesPanelView } from '../../data/annotated-images.models';
import { AnnotatedImageItemComponent } from '../annotated-image-item/annotated-image-item.component';

import { PanelHeightDirective } from './panel-height.directive';

const OPTION_ID_PREFIX = 'annotated-image-';

/** How the panel asks to close: `refocus` — the focus goes back to the images control (Escape, FR-020). */
export interface PanelClose {
    readonly refocus: boolean;
}

/** FR-005: directly under the field's row, its left edges aligned. */
const UNDER_THE_ROW: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
];

/**
 * FR-011: the active item after the list changed — the same image while it is listed; when it left, the
 * one that took its place, or the previous when it was the last; nothing when none remain.
 */
function keepActive(
    items: readonly AnnotatedImageItem[],
    previous: { readonly source: readonly AnnotatedImageItem[]; readonly value: string | null } | undefined,
): string | null {
    const id = previous?.value ?? null;
    if (id === null) return items[0]?.id ?? null;
    if (items.some(item => item.id === id)) return id;
    const index = previous?.source.findIndex(item => item.id === id) ?? 0;
    return items[Math.min(Math.max(index, 0), items.length - 1)]?.id ?? null;
}

/**
 * The images panel (annotated-images FR-005, FR-009–FR-011, FR-020, FR-021, FR-023): an overlay under the
 * search field's row, over the page, as wide as the row. Loading, empty, or a virtual listbox of the
 * annotated images with `aria-activedescendant`, so recycled items never lose focus; Arrow, Home, End,
 * Enter, Space and Escape; focus leaving it closes it, except into the viewer opened from it (FR-015).
 * No animation, so "reduce motion" needs nothing (FR-023). Presentational: the images control dispatches.
 * Its code is deferred: it never reaches the first page (FR-025).
 */
@Component({
    selector: 'app-annotated-images-panel',
    imports: [CdkConnectedOverlay, ScrollingModule, AnnotatedImageItemComponent, PanelHeightDirective],
    templateUrl: './annotated-images-panel.component.html',
})
export class AnnotatedImagesPanelComponent {
    readonly open = input(false);
    /** FR-005: the search field's row, which the panel drops down from. */
    readonly origin = input<Element | null>(null);
    /** FR-005, FR-022: the row's width in CSS px — the panel spans it, within the window. */
    readonly width = input<number | null>(null);
    readonly view = input.required<ImagesPanelView>();
    /** FR-019: the device reports itself offline. */
    readonly offline = input(false);
    readonly itemHeight = input(DEFAULT_ANNOTATED_IMAGES_CONFIG.itemHeightPx);
    readonly overscan = input(DEFAULT_ANNOTATED_IMAGES_CONFIG.overscanItems);
    /**
     * FR-015, QA 2026-12-07 BUG 4: the viewer is open over the panel. Its first ~100 ms the focus is still on
     * the list, so the panel leaves every key — Escape above all — to the viewer meanwhile.
     */
    readonly viewerOpen = input(false);

    /** FR-012: an image was chosen. */
    readonly chosen = output<string>();
    readonly closed = output<PanelClose>();
    /** FR-010: the ids of the items near the visible part, top to bottom, whenever they change. */
    readonly visibleIdsChange = output<readonly string[]>();

    protected readonly panelId = ANNOTATED_IMAGES_PANEL_ID;
    protected readonly positions = UNDER_THE_ROW;
    /** Never opened without its row (the template checks); the point only satisfies the type meanwhile. */
    protected readonly anchor = computed(
        (): FlexibleConnectedPositionStrategyOrigin => this.origin() ?? { x: 0, y: 0 },
    );
    private readonly injector = inject(Injector);
    private readonly section = viewChild<ElementRef<HTMLElement>>('section');
    private readonly message = viewChild<ElementRef<HTMLElement>>('message');
    private readonly viewport = viewChild(CdkVirtualScrollViewport);

    protected readonly items = computed((): readonly AnnotatedImageItem[] => {
        const view = this.view();
        return view.status === 'ready' ? view.items : [];
    });
    private readonly activeId = linkedSignal<readonly AnnotatedImageItem[], string | null>({
        source: this.items,
        computation: keepActive,
    });
    protected readonly activeDescendant = computed(() => {
        const id = this.activeId();
        return id === null ? null : OPTION_ID_PREFIX + id;
    });
    protected readonly bufferPx = computed(() => this.overscan() * this.itemHeight());
    private readonly renderedRange = signal<ListRange>({ start: 0, end: 0 });
    /** FR-010: what the CDK renders — the visible part and its buffer. */
    private readonly visibleIds = computed(() => {
        const { start, end } = this.renderedRange();
        return this.items()
            .slice(start, end)
            .map(item => item.id);
    });
    /** FR-015: an image was just chosen — focus going into its viewer must not close the panel. */
    private isViewerOpening = false;

    constructor() {
        // FR-020: opened, the focus goes to the first item (or the message); FR-009: when the list
        // replaces the loading message, the focus follows it.
        // When the last image goes, the images control takes the focus (FR-011), not the empty message.
        let wasOpen = false;
        let previousStatus: ImagesPanelView['status'] | null = null;
        effect(() => {
            const open = this.open();
            const status = this.view().status;
            untracked(() => {
                const isOpening = open && !wasOpen;
                const isLoaded = previousStatus === 'loading' && status !== 'loading';
                wasOpen = open;
                previousStatus = status;
                if (!open || (!isOpening && !isLoaded)) return;
                if (isOpening) this.activeId.set(this.items()[0]?.id ?? null);
                afterNextRender(() => this.focusMain(status), { injector: this.injector });
            });
        });
        effect(onCleanup => {
            const viewport = this.viewport();
            if (!viewport) return;
            const subscription = viewport.renderedRangeStream.subscribe(range => this.renderedRange.set(range));
            onCleanup(() => subscription.unsubscribe());
        });
        let lastVisible = '';
        effect(() => {
            const ids = this.visibleIds();
            const key = ids.join('\n');
            if (ids.length === 0 || key === lastVisible) return;
            lastVisible = key;
            untracked(() => this.visibleIdsChange.emit(ids));
        });
        // The list's height follows its items; the viewport measures itself again.
        effect(() => {
            const count = this.items().length;
            const viewport = this.viewport();
            if (viewport && count > 0) afterNextRender(() => viewport.checkViewportSize(), { injector: this.injector });
        });
    }

    protected trackById(_index: number, item: AnnotatedImageItem): string {
        return item.id;
    }

    protected optionId(item: AnnotatedImageItem): string {
        return OPTION_ID_PREFIX + item.id;
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (this.viewerOpen()) return;
        this.isViewerOpening = false;
        if (event.key === 'Escape') {
            event.preventDefault();
            this.closed.emit({ refocus: true });
            return;
        }
        if (this.view().status !== 'ready') return;
        const items = this.items();
        const index = items.findIndex(item => item.id === this.activeId());
        switch (event.key) {
            case 'ArrowDown':
                this.moveTo(Math.min(index + 1, items.length - 1));
                break;
            case 'ArrowUp':
                this.moveTo(Math.max(index - 1, 0));
                break;
            case 'Home':
                this.moveTo(0);
                break;
            case 'End':
                this.moveTo(items.length - 1);
                break;
            case 'Enter':
            case ' ': {
                const id = this.activeId();
                if (id !== null) this.choose(id);
                break;
            }
            default:
                return;
        }
        event.preventDefault();
    }

    /** Clicks are delegated: items are recycled, the listbox is not. */
    protected onClick(event: Event): void {
        if (!(event.target instanceof Element)) return;
        const option = event.target.closest('[role="option"]');
        if (!option?.id.startsWith(OPTION_ID_PREFIX)) return;
        this.choose(option.id.slice(OPTION_ID_PREFIX.length));
    }

    protected onFocusIn(): void {
        this.isViewerOpening = false;
    }

    /** FR-020: focus leaving the panel closes it — except into the viewer opened from it (FR-015). */
    protected onFocusOut(event: FocusEvent): void {
        if (this.isViewerOpening) return;
        const next = event.relatedTarget;
        if (next instanceof Node && this.section()?.nativeElement.contains(next)) return;
        this.closed.emit({ refocus: false });
    }

    private choose(id: string): void {
        this.activeId.set(id);
        this.isViewerOpening = true;
        this.chosen.emit(id);
    }

    private moveTo(index: number): void {
        const item = this.items()[index];
        if (!item) return;
        this.activeId.set(item.id);
        const viewport = this.viewport();
        if (!viewport) return;
        const { start, end } = viewport.getRenderedRange();
        if (index < start || index >= end - 1) viewport.scrollToIndex(index);
    }

    private focusMain(status: ImagesPanelView['status']): void {
        if (!this.open()) return;
        if (status === 'ready') {
            const viewport = this.viewport();
            viewport?.elementRef.nativeElement.focus({ preventScroll: true });
            const index = this.items().findIndex(item => item.id === this.activeId());
            if (viewport && index > 0) viewport.scrollToIndex(index);
        } else {
            this.message()?.nativeElement.focus({ preventScroll: true });
        }
    }
}
