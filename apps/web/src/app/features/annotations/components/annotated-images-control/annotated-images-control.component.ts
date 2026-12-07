import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ViewportRuler } from '@angular/cdk/scrolling';
import { DOCUMENT } from '@angular/common';
import {
    afterNextRender,
    Component,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    Injector,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatIconButton } from '@angular/material/button';
import { Store } from '@ngrx/store';

import { ANNOTATED_IMAGES_CONFIG } from '../../../../core/config/annotated-images-config.token';
import { WHEN_IDLE } from '../../../../core/lifecycle/when-idle.token';
import { AppLogger } from '../../../../core/logging/app-logger';
import { ANNOTATED_IMAGES_PANEL_ID } from '../../data/annotated-images.models';
import { annotationsActions } from '../../state/annotations.actions';
import {
    selectAnnotatedImageCount,
    selectImagesPanelOffline,
    selectImagesPanelOpen,
    selectImagesPanelView,
    selectViewerOpen,
} from '../../state/annotations.selectors';
import { AnnotatedImagesPanelComponent } from '../annotated-images-panel/annotated-images-panel.component';
import type { PanelClose } from '../annotated-images-panel/annotated-images-panel.component';

/** FR-021: the number of images as it is said. */
function countText(count: number): string {
    if (count === 0) return 'No images with polygons yet';
    return count === 1 ? '1 image with polygons' : `${count} images with polygons`;
}

/**
 * "Images with polygons" (annotated-images FR-001–FR-004, FR-021, FR-024, FR-025), in the search page's
 * row slot (ADR-0015): a container like the viewer — it reads the annotations store and dispatches. The
 * button is the same static markup on the prebuilt page and in the browser (no count, no state the
 * server cannot know); before the app takes over it has no listener, so it opens nothing. The panel's code
 * is deferred to the first use, prefetched when the browser is idle, so it never weighs on the first page.
 */
@Component({
    selector: 'app-annotated-images-control',
    imports: [MatIconButton, AnnotatedImagesPanelComponent],
    templateUrl: './annotated-images-control.component.html',
})
export class AnnotatedImagesControlComponent {
    private readonly store = inject(Store);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly logger = inject(AppLogger);
    protected readonly config = inject(ANNOTATED_IMAGES_CONFIG);
    private readonly trigger = viewChild.required<MatIconButton, ElementRef<HTMLButtonElement>>('trigger', {
        read: ElementRef,
    });

    protected readonly isOpen = this.store.selectSignal(selectImagesPanelOpen);
    protected readonly view = this.store.selectSignal(selectImagesPanelView);
    protected readonly offline = this.store.selectSignal(selectImagesPanelOffline);
    private readonly count = this.store.selectSignal(selectAnnotatedImageCount);
    protected readonly isViewerOpen = this.store.selectSignal(selectViewerOpen);
    protected readonly panelId = ANNOTATED_IMAGES_PANEL_ID;

    /** FR-025: the panel's code loads on the first use (or, prefetched, when the browser is idle). */
    protected readonly isRequested = signal(false);
    protected readonly isIdle = signal(false);
    /** FR-005: the search field's row (`data-search-row`, ADR-0015), which the panel drops down from. */
    protected readonly row = signal<Element | null>(null);
    protected readonly rowWidth = signal<number | null>(null);
    /** FR-025: when this control came to life, read off an event made now — the clock of every `timeStamp`. */
    private readonly createdAt = this.document.createEvent('Event').timeStamp;
    /** FR-011: the focus is being moved to the control by the rule — the panel's "focus left" is not a close. */
    private isMovingFocus = false;

    constructor() {
        const whenIdle = inject(WHEN_IDLE);
        let cancelPrefetch = (): void => undefined;
        afterNextRender(() => {
            this.row.set(this.host.nativeElement.closest('[data-search-row]'));
            if (this.isOpen()) this.openPanel();
            cancelPrefetch = whenIdle(() => this.isIdle.set(true));
        });
        // FR-022, edge case "resized or rotated": the panel keeps the row's width.
        inject(ViewportRuler)
            .change(100)
            .pipe(takeUntilDestroyed())
            .subscribe(() => this.measureRow());
        inject(DestroyRef).onDestroy(() => {
            cancelPrefetch();
            if (this.isOpen()) this.store.dispatch(annotationsActions.imagesPanelToggled({ open: false }));
        });
        this.announceCounts();
        this.focusControlWhenEmptied();
    }

    /**
     * FR-004: the button opens the panel, and closes it again with the focus on itself. FR-025: a press made
     * before the app took over — which hydration's event replay hands in afterwards — opens nothing.
     */
    protected toggle(event: Event): void {
        if (event.timeStamp < this.createdAt) return;
        if (this.isOpen()) {
            this.close({ refocus: true });
            return;
        }
        this.openPanel();
        this.store.dispatch(annotationsActions.imagesPanelToggled({ open: true }));
    }

    /** While open, pressing the button must not move the focus out of the panel, which would close it first. */
    protected onMouseDown(event: MouseEvent): void {
        if (this.isOpen()) event.preventDefault();
    }

    /** The focus leaving a panel already closing asks again; it is closed once. */
    protected close({ refocus }: PanelClose): void {
        if (!this.isOpen() || this.isMovingFocus) return;
        this.store.dispatch(annotationsActions.imagesPanelToggled({ open: false }));
        if (refocus) this.trigger().nativeElement.focus();
    }

    protected onChosen(imageId: string): void {
        this.store.dispatch(annotationsActions.annotatedImageChosen({ imageId }));
    }

    protected onVisible(ids: readonly string[]): void {
        this.store.dispatch(annotationsActions.imagesVisible({ ids }));
    }

    private openPanel(): void {
        this.isRequested.set(true);
        this.measureRow();
    }

    private measureRow(): void {
        const row = this.row();
        if (row) this.rowWidth.set(row.getBoundingClientRect().width);
    }

    /** FR-021: the number of images once per opening, once it is known, then once per change while open. */
    private announceCounts(): void {
        let said: number | null = null;
        effect(() => {
            const isOpen = this.isOpen();
            const isKnown = this.view().status !== 'loading';
            const count = this.count();
            if (!isOpen) {
                said = null;
                return;
            }
            if (!isKnown || count === said) return;
            said = count;
            untracked(() => {
                this.announcer
                    .announce(countText(count))
                    .catch((error: unknown) => this.logger.warn('Announcement failed', { count, error }));
            });
        });
    }

    /**
     * FR-011: when the last image leaves the open panel the focus goes to the control — once the viewer
     * over it has closed (FR-015), and only if nothing else took it.
     */
    private focusControlWhenEmptied(): void {
        let isEmptied = false;
        let hadItems = false;
        effect(() => {
            const isOpen = this.isOpen();
            const status = this.view().status;
            const isViewerOpen = this.isViewerOpen();
            if (!isOpen) {
                isEmptied = false;
                hadItems = false;
                return;
            }
            if (status === 'ready') hadItems = true;
            else if (status === 'empty' && hadItems) {
                hadItems = false;
                isEmptied = true;
            }
            if (!isEmptied || isViewerOpen) return;
            isEmptied = false;
            untracked(() => {
                const active = this.document.activeElement;
                const isInPanel = active !== null && this.document.getElementById(this.panelId)?.contains(active);
                if (active !== null && active !== this.document.body && !isInPanel) return;
                // Moved by the rule, not by the user: the panel stays open on its empty state (FR-009).
                this.isMovingFocus = true;
                this.trigger().nativeElement.focus();
                this.isMovingFocus = false;
            });
        });
    }
}
