import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NgOptimizedImage } from '@angular/common';
import {
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    linkedSignal,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogClose, MatDialogContent, MatDialogTitle } from '@angular/material/dialog';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { Store } from '@ngrx/store';

import { ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { IdGenerator } from '../../../../core/id/id-generator';
import { AppLogger } from '../../../../core/logging/app-logger';
import { SearchResult } from '../../../search';
import { UNTITLED_IMAGE } from '../../data/annotated-images.models';
import { MIN_POLYGON_VERTICES, Frame, Vertex } from '../../data/annotation.models';
import { knownTitle, toImageTitle } from '../../data/image-title';
import { annotationsActions } from '../../state/annotations.actions';
import { selectImage, selectPolygonsForImage, selectViewerImage } from '../../state/annotations.selectors';
import {
    DRAFT_HINT_CLOSABLE,
    DRAFT_HINT_FEW,
    EditorToolbarComponent,
} from '../editor-toolbar/editor-toolbar.component';
import { PolygonCanvasComponent, PolygonMove, PolygonTurn } from '../polygon-canvas/polygon-canvas.component';

export interface PolygonEditorData {
    readonly result: SearchResult;
    /** Annotated-images FR-012, FR-016: opened from the images panel — the picture comes from a lookup. */
    readonly isFromPanel?: boolean;
}

type ImageStatus = 'loading' | 'ready' | 'error';

/** What the picture area shows (PWA FR-006, FR-012): the load status, or that the image is not saved offline. */
type PictureState = ImageStatus | 'unavailable';

/** One `<img>` per attempt: the attempt is its key, so a new attempt builds a new element. */
interface ImageSource {
    readonly attempt: number;
    readonly src: string;
}

/**
 * The viewer and editor of one image (plan § Components), opened by the
 * openViewer effect. The picture is a plain `<img>` (NASA assets send no
 * CORS headers, so a canvas must not draw them — ADR-0003); a transparent
 * canvas over it draws the polygons. The area is reserved from the known
 * proportions before the picture arrives (FR-002), and every finished
 * gesture becomes a store action (ADR-0002).
 *
 * PWA FR-006, FR-011, FR-012: the picture's source comes from the store —
 * pending (loading, nothing requested), the network as before (reported
 * once loaded, so it is saved), a saved copy through a plain `<img [src]>`
 * (`NgOptimizedImage` refuses `blob:` URLs, NG02952), or unavailable
 * offline, whose "Try again" looks again without a request.
 */
@Component({
    selector: 'app-polygon-editor-dialog',
    imports: [
        NgOptimizedImage,
        MatDialogTitle,
        MatDialogContent,
        MatDialogClose,
        MatButton,
        MatIconButton,
        MatProgressSpinner,
        PolygonCanvasComponent,
        EditorToolbarComponent,
    ],
    host: { '[style.--image-aspect]': 'aspect()' },
    templateUrl: './polygon-editor-dialog.component.html',
    styleUrl: './polygon-editor-dialog.component.scss',
})
export class PolygonEditorDialogComponent {
    private readonly store = inject(Store);
    private readonly ids = inject(IdGenerator);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly logger = inject(AppLogger);
    protected readonly config = inject(ANNOTATIONS_CONFIG);
    private readonly data = inject<PolygonEditorData>(MAT_DIALOG_DATA);
    protected readonly result = this.data.result;

    private readonly image = this.store.selectSignal(selectImage(this.result.id));
    protected readonly polygons = this.store.selectSignal(selectPolygonsForImage(this.result.id));
    protected readonly count = computed(() => this.polygons().length);

    /** PWA FR-006, FR-012: where the picture comes from; `null` while it is being found. */
    protected readonly viewerImage = this.store.selectSignal(selectViewerImage(this.result.id));
    /** Starts over whenever the source changes: a new source is a new load. */
    protected readonly status = linkedSignal<unknown, ImageStatus>({
        source: this.viewerImage,
        computation: () => 'loading',
    });
    protected readonly savedSrc = computed(() => {
        const source = this.viewerImage();
        return source?.kind === 'saved' ? source.src : null;
    });
    /**
     * The network picture: the result's, or — opened from the images panel — the library lookup's
     * (annotated-images FR-012); `null` when there is none, which is the viewer's error (FR-016).
     */
    private readonly networkImage = computed(() => {
        const source = this.viewerImage();
        return source?.kind === 'network' ? (source.image ?? this.result.image) : null;
    });
    protected readonly picture = computed((): PictureState => {
        const source = this.viewerImage();
        if (source === null) return 'loading';
        if (source.kind === 'unavailable') return 'unavailable';
        if (source.kind === 'network' && !this.networkImage()) return 'error';
        return this.status();
    });
    /**
     * FR-003: "Try again" when another attempt can help — a picture that failed, or (annotated-images
     * FR-016) a viewer opened from the panel, whose lookup is asked again.
     */
    protected readonly canRetry = computed(
        () => this.sources().length > 0 || this.savedSrc() !== null || this.data.isFromPanel === true,
    );
    /**
     * The stored title, else the result's; an image opened from the panel without one reads "Untitled
     * image" — and takes the library's the moment it is kept (annotated-images FR-008, D2).
     */
    protected readonly title = computed(
        () => knownTitle(this.image()?.title) ?? knownTitle(this.result.title) ?? UNTITLED_IMAGE,
    );
    private readonly attempt = signal(0);
    protected readonly selectedId = signal<string | null>(null);
    protected readonly angle = signal<number | null>(null);
    /** A message from the editor about the draft: a refused close or the vertex limit (FR-007, FR-011). */
    protected readonly hint = signal<string | null>(null);
    /** Vertices of the draft being drawn, `null` without one (FR-029, changed 2026-12-07). */
    protected readonly draftSize = signal<number | null>(null);
    private readonly isAtPolygonLimit = computed(() => this.count() >= this.config.maxPolygonsPerImage);
    /**
     * FR-011, FR-029: the hint line. The polygon limit follows the image itself — shown once it holds the
     * most polygons, gone once it is below — not the last refused press (QA re-test 4, 2026-12-04).
     */
    protected readonly hintLine = computed(
        () =>
            this.hint() ??
            (this.isAtPolygonLimit() ? `An image holds at most ${this.config.maxPolygonsPerImage} polygons` : null) ??
            draftHint(this.draftSize()),
    );
    protected readonly hasSelection = computed(() => this.selectedId() !== null);

    private readonly canvas = viewChild(PolygonCanvasComponent);
    /** Set by "Remove all": once the image is empty, the focus goes back to the drawing area (FR-004, QA). */
    private clearAsked = false;
    /** A gesture is under way on the canvas (sync FR-010); closing the editor must not leave the gate shut. */
    private isGestureActive = false;

    /** The stored frame is the authority; before it, the search result's dimensions (FR-002, FR-023). */
    protected readonly frame = computed((): Frame | null => {
        const stored = this.image();
        if (stored) return { width: stored.frameWidth, height: stored.frameHeight };
        const known = this.result.image;
        return known?.width && known.height ? { width: known.width, height: known.height } : null;
    });

    /**
     * FR-002 (changed 2026-12-03): the reserved area's proportions — the frame's, else whatever link of the
     * result had dimensions (preview dimensions count as known), else 4:3 until the picture tells.
     */
    protected readonly aspect = computed(() => {
        const frame = this.frame();
        return frame ? frame.width / frame.height : (this.result.image?.aspect ?? this.config.fallbackAspect);
    });

    /**
     * One source per attempt, so "Try again" builds a fresh `<img>` with a cache-busting query (FR-003).
     * The template tracks the attempt, not the URL: tracking the URL by identity re-created the whole
     * list on purpose but tripped Angular's NG0956 dev warning on every retry.
     */
    protected readonly sources = computed((): readonly ImageSource[] => {
        const url = this.networkImage()?.url;
        if (!url) return [];
        const attempt = this.attempt();
        return [{ attempt, src: attempt === 0 ? url : `${url}${url.includes('?') ? '&' : '?'}r=${attempt}` }];
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            if (this.isGestureActive) this.store.dispatch(annotationsActions.gestureChanged({ active: false }));
        });
        // FR-032: say it when the number changes, not when the editor opens.
        let previous = this.count();
        effect(() => {
            const count = this.count();
            if (count === previous) return;
            previous = count;
            if (count === 0 && this.clearAsked) {
                this.clearAsked = false;
                untracked(() => this.focusEditor());
            }
            const text = count === 1 ? '1 polygon on this image' : `${count} polygons on this image`;
            untracked(() => {
                this.announcer
                    .announce(text)
                    .catch((error: unknown) => this.logger.warn('Announcement failed', { count, error }));
            });
        });
    }

    protected onLoad(event: Event): void {
        const img = event.target;
        if (img instanceof HTMLImageElement && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const title = toImageTitle(this.result.title);
            this.store.dispatch(
                annotationsActions.frameMeasured({
                    imageId: this.result.id,
                    width: img.naturalWidth,
                    height: img.naturalHeight,
                    ...(title === undefined ? {} : { title }),
                }),
            );
        }
        this.status.set('ready');
        // PWA FR-011: a picture from the network is saved for offline use; a saved one already is.
        const url = this.networkImage()?.url;
        if (url) {
            this.store.dispatch(annotationsActions.imageLoaded({ resultId: this.result.id, url }));
        }
    }

    protected onError(): void {
        this.status.set('error');
    }

    protected retry(): void {
        // PWA User Story 2 scenario 5: offline, the source is looked for again — no request is made.
        if (this.viewerImage()?.kind === 'network') this.attempt.update(n => n + 1);
        this.store.dispatch(annotationsActions.viewerRetried({ imageId: this.result.id }));
        this.status.set('loading');
        this.focusEditor(); // the "Try again" button just went away (FR-004, QA)
    }

    protected onDrawn(vertices: readonly Vertex[]): void {
        this.hint.set(null);
        const polygon = { id: this.ids.next(), imageId: this.result.id, vertices, createdAt: Date.now() };
        this.store.dispatch(annotationsActions.polygonAdded({ polygon }));
    }

    protected onMoved({ id, vertices }: PolygonMove): void {
        this.store.dispatch(annotationsActions.polygonMoved({ id, vertices, at: Date.now() }));
    }

    protected onRotated({ id, rotation }: PolygonTurn): void {
        this.store.dispatch(annotationsActions.polygonRotated({ id, rotation, at: Date.now() }));
    }

    /** Sync FR-010: incoming changes wait while the user is in the middle of a gesture. */
    protected onInteraction(active: boolean): void {
        this.isGestureActive = active;
        this.store.dispatch(annotationsActions.gestureChanged({ active }));
    }

    protected onRemoved(id: string): void {
        this.store.dispatch(annotationsActions.polygonRemoved({ id }));
    }

    /**
     * FR-004: keyboard focus stays inside the viewer. When the control that
     * had it disappears or is disabled, the drawing area takes it.
     */
    private focusEditor(): void {
        this.canvas()?.focus();
    }

    /** The polygon limit needs nothing here: a refused press only happens at the limit, which `hintLine` shows. */
    protected onLimit(limit: 'polygons' | 'vertices'): void {
        if (limit === 'vertices') this.hint.set(`A polygon has at most ${this.config.maxVertices} points`);
    }

    protected onDeleteSelected(): void {
        const id = this.selectedId();
        if (id === null) return;
        this.selectedId.set(null);
        this.onRemoved(id);
        this.focusEditor(); // "Delete selected" is disabled now; the focus must not fall out of the dialog (QA)
    }

    /** FR-027: the confirmation is the confirmClear effect's business, as in the query history. */
    protected onRemoveAll(): void {
        this.clearAsked = true;
        this.store.dispatch(annotationsActions.clearRequested({ imageId: this.result.id }));
    }
}

/** FR-029 (changed 2026-12-07): while drawing, the hint line says what ends the draft. */
function draftHint(size: number | null): string | null {
    if (size === null) return null;
    return size < MIN_POLYGON_VERTICES ? DRAFT_HINT_FEW : DRAFT_HINT_CLOSABLE;
}
