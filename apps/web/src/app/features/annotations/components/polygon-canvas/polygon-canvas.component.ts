import { DOCUMENT } from '@angular/common';
import {
    afterNextRender,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    input,
    model,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';

import { AnnotationsConfig, DEFAULT_ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { AppLogger } from '../../../../core/logging/app-logger';
import { Frame, Polygon, Vertex } from '../../data/annotation.models';
import { normaliseAngle, toImage, View } from '../../data/geometry';

import { PolygonPath, PolygonPaths, render } from './canvas-renderer';
import { hitTest } from './hit-test';
import { Emit, IDLE, Interaction, InteractionContext, InteractionEvent, step } from './interaction';

export interface PolygonMove {
    readonly id: string;
    readonly vertices: readonly Vertex[];
}

export interface PolygonTurn {
    readonly id: string;
    readonly rotation: number;
}

/** Without `Path2D` (no browser) nothing is drawn, but nothing throws either. */
const NO_PATH: PolygonPath = { moveTo: () => undefined, lineTo: () => undefined, closePath: () => undefined };
const NUDGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '[', ']', 'Delete', 'Backspace']);

/**
 * The drawing surface over the picture (plan § Components): converts
 * pointer and key events into the pure state machine's events, hit-tests in
 * image pixels, and draws one frame per change. The draft, the drag, the
 * rotation and the keyboard nudge live here as signals; only a finished
 * gesture leaves as an output (ADR-0002, FR-013).
 */
@Component({
    selector: 'app-polygon-canvas',
    templateUrl: './polygon-canvas.component.html',
    styleUrl: './polygon-canvas.component.scss',
    // Events of the inner <canvas> bubble here; Escape stopped here never reaches the dialog.
    host: {
        '(pointerdown)': 'onPointerDown($event)',
        '(pointermove)': 'onPointerMove($event)',
        '(pointerup)': 'onPointerUp()',
        '(pointercancel)': 'feed({ type: "cancel" })',
        '(dblclick)': 'feed({ type: "doubleClick" })',
        '(keydown)': 'onKeyDown($event)',
        '(keyup)': 'onKeyUp($event)',
    },
})
export class PolygonCanvasComponent {
    /** The image's polygons, bottom to top. */
    readonly polygons = input.required<readonly Polygon[]>();
    readonly frame = input.required<Frame>();
    readonly config = input<AnnotationsConfig>(DEFAULT_ANNOTATIONS_CONFIG);
    readonly selectedId = model<string | null>(null);

    readonly polygonDrawn = output<readonly Vertex[]>();
    readonly polygonMoved = output<PolygonMove>();
    readonly polygonRotated = output<PolygonTurn>();
    readonly polygonRemoved = output<string>();
    /** A message for the hint line; `null` when it no longer applies (FR-007, changed 2026-12-03). */
    readonly hint = output<string | null>();
    readonly limitHit = output<'polygons' | 'vertices'>();
    /** Degrees of the selected polygon, live while it turns (FR-021); `null` without a selection. */
    readonly angleChange = output<number | null>();
    /**
     * A gesture — a draft, a drag, a rotation, a nudge — started (`true`) or ended (`false`). The end is
     * reported before the gesture's fact, so changes held back meanwhile land first (sync FR-010).
     */
    readonly interactionChanged = output<boolean>();
    /** How many vertices the open draft has, `null` without one: the hint line says what ends it (FR-029). */
    readonly draftSize = output<number | null>();

    protected readonly label =
        'Polygon editor. Click to add points, click the first point or press Enter to close. ' +
        'Select a polygon with a click, or with Enter or Space; drag it, turn it with its handle, ' +
        'move it with the arrow keys, ' +
        'rotate it with [ and ], remove it with Delete.';

    private readonly surface = viewChild.required<ElementRef<HTMLCanvasElement>>('surface');
    private readonly destroyRef = inject(DestroyRef);
    private readonly window = inject(DOCUMENT).defaultView;
    private readonly logger = inject(AppLogger);
    private contextMissingReported = false;
    private readonly interaction = signal<Interaction>(IDLE);
    private readonly displaySize = signal<{ readonly width: number; readonly height: number } | null>(null);
    private readonly dpr = signal(1);
    private readonly paths = new PolygonPaths(() => (typeof Path2D === 'function' ? new Path2D() : NO_PATH));
    private frameRequested = false;

    /** One uniform scale from image pixels to the screen (FR-022, FR-023); `null` until the canvas has a size. */
    private readonly view = computed((): View | null => {
        const size = this.displaySize();
        if (!size || size.width <= 0) return null;
        return { scale: size.width / this.frame().width, offsetX: 0, offsetY: 0 };
    });

    private readonly angle = computed((): number | null => {
        const now = this.interaction();
        // The live rotation is normalised only when it is stored; the readout is normalised always (review).
        const degrees = (radians: number): number => (normaliseAngle(radians) * 180) / Math.PI;
        if (now.kind === 'rotating' || now.kind === 'nudging') return degrees(now.rotation);
        const selected = this.polygons().find(polygon => polygon.id === this.selectedId());
        return selected ? degrees(selected.rotation) : null;
    });

    constructor() {
        afterNextRender(() => {
            const observer = new ResizeObserver(([entry]) => {
                if (!entry) return;
                this.dpr.set(this.window?.devicePixelRatio ?? 1);
                this.displaySize.set({ width: entry.contentRect.width, height: entry.contentRect.height });
            });
            observer.observe(this.canvas);
            this.destroyRef.onDestroy(() => observer.disconnect());
        });

        // FR-028: any change asks for one frame; several changes before it share it.
        effect(() => {
            this.polygons();
            this.interaction();
            this.selectedId();
            this.view();
            this.dpr();
            untracked(() => this.requestFrame());
        });

        effect(() => {
            const angle = this.angle();
            untracked(() => this.angleChange.emit(angle));
        });
    }

    /** The dialog hands the focus back here when a control it was on goes away (FR-004). */
    focus(): void {
        this.canvas.focus({ preventScroll: true });
    }

    protected onPointerDown(event: PointerEvent): void {
        const view = this.view();
        if (!view) return;
        // Mobile browsers scroll the visual viewport to a focused element; under a finger that moves the picture.
        this.canvas.focus({ preventScroll: true });
        if (typeof event.pointerId === 'number') this.canvas.setPointerCapture?.(event.pointerId);
        const pt = this.toImage(event, view);
        const hit = hitTest(pt, this.polygons(), this.selectedId(), view, this.config());
        this.feed({ type: 'pointerDown', pt, hit });
    }

    protected onPointerMove(event: PointerEvent): void {
        const view = this.view();
        if (!view || this.interaction().kind === 'idle') return;
        this.feed({ type: 'pointerMove', pt: this.toImage(event, view), shift: event.shiftKey });
    }

    protected onPointerUp(): void {
        this.feed({ type: 'pointerUp' });
    }

    /**
     * Escape belongs to the editor only while a gesture is under way — a
     * draft above all (FR-005, FR-009); otherwise it reaches the dialog,
     * which closes, a selection included (FR-004, QA re-test 2026-12-03).
     * Editing keys never scroll the page.
     */
    protected onKeyDown(event: KeyboardEvent): void {
        if (this.selectWithKeyboard(event)) return;
        const busy = this.interaction().kind !== 'idle';
        if (event.key === 'Escape' && busy) {
            event.preventDefault();
            event.stopPropagation();
        }
        if (this.selectedId() !== null && NUDGE_KEYS.has(event.key)) event.preventDefault();
        this.feed({ type: 'key', key: event.key, shift: event.shiftKey });
    }

    /**
     * SC-007 (as built): with no gesture under way, Enter or Space selects
     * the next polygon from the top of the stack (Shift: the previous one),
     * so a polygon can be chosen with the keyboard alone. While drawing,
     * Enter still closes the draft (FR-007).
     */
    private selectWithKeyboard(event: KeyboardEvent): boolean {
        const polygons = this.polygons();
        if (this.interaction().kind !== 'idle' || polygons.length === 0) return false;
        if (event.key !== ' ' && event.key !== 'Enter') return false;
        event.preventDefault();
        const current = polygons.findIndex(polygon => polygon.id === this.selectedId());
        const direction = event.shiftKey ? 1 : -1; // the stack's top is the last element
        const start = current === -1 ? (event.shiftKey ? -1 : polygons.length) : current;
        const next = (start + direction + polygons.length) % polygons.length;
        this.selectedId.set(polygons[next]?.id ?? null);
        return true;
    }

    protected onKeyUp(event: KeyboardEvent): void {
        this.feed({ type: 'keyUp', key: event.key });
    }

    protected feed(event: InteractionEvent): void {
        const context = this.context();
        if (!context) return;
        const wasBusy = this.interaction().kind !== 'idle';
        const wasDraftSize = draftSizeOf(this.interaction());
        const next = step(this.interaction(), event, context);
        this.interaction.set(next.state);
        const isBusy = next.state.kind !== 'idle';
        if (isBusy !== wasBusy) this.interactionChanged.emit(isBusy);
        const draftSize = draftSizeOf(next.state);
        if (draftSize !== wasDraftSize) this.draftSize.emit(draftSize);
        for (const fact of next.emit) this.announce(fact);
    }

    private get canvas(): HTMLCanvasElement {
        return this.surface().nativeElement;
    }

    private context(): InteractionContext | null {
        const view = this.view();
        if (!view) return null;
        return {
            config: this.config(),
            view,
            polygons: this.polygons(),
            frame: this.frame(),
            selectedId: this.selectedId(),
        };
    }

    private announce(fact: Emit): void {
        switch (fact.type) {
            case 'drawn':
                return this.polygonDrawn.emit(fact.vertices);
            case 'moved':
                return this.polygonMoved.emit({ id: fact.id, vertices: fact.vertices });
            case 'rotated':
                return this.polygonRotated.emit({ id: fact.id, rotation: fact.rotation });
            case 'select':
                return this.selectedId.set(fact.id);
            case 'remove':
                this.selectedId.set(null);
                return this.polygonRemoved.emit(fact.id);
            case 'hint':
                return this.hint.emit(fact.text);
            case 'limit':
                return this.limitHit.emit(fact.limit);
        }
    }

    private toImage(event: MouseEvent, view: View): Vertex {
        const rect = this.canvas.getBoundingClientRect();
        return toImage({ x: event.clientX - rect.left, y: event.clientY - rect.top }, view);
    }

    private requestFrame(): void {
        if (this.frameRequested || !this.window) return;
        this.frameRequested = true;
        this.window.requestAnimationFrame(() => {
            this.frameRequested = false;
            this.draw();
        });
    }

    private draw(): void {
        const view = this.view();
        const size = this.displaySize();
        if (!view || !size) return;
        const context = this.canvas.getContext('2d');
        if (!context) {
            // Too many live contexts or a GPU problem: say so once instead of a silently blank editor (review).
            if (!this.contextMissingReported) {
                this.contextMissingReported = true;
                this.logger.warn('The polygon canvas has no 2D context; polygons cannot be drawn', {});
            }
            return;
        }
        const dpr = this.dpr();
        const width = Math.round(size.width * dpr);
        const height = Math.round(size.height * dpr);
        if (this.canvas.width !== width) this.canvas.width = width;
        if (this.canvas.height !== height) this.canvas.height = height;
        render(context, {
            polygons: this.polygons(),
            paths: this.paths,
            interaction: this.interaction(),
            selectedId: this.selectedId(),
            view,
            size,
            dpr,
            config: this.config(),
        });
    }
}

function draftSizeOf(interaction: Interaction): number | null {
    return interaction.kind === 'drawing' ? interaction.vertices.length : null;
}
