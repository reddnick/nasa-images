import { AnnotationsConfig } from '../../../../core/config/annotations-config.token';
import { Frame, Polygon, Vertex } from '../../data/annotation.models';
import { View } from '../../data/geometry';

/**
 * The shapes of the editor's state machine (plan § Interaction state
 * machine, § Transient). Points are image pixels. The transitions live in
 * `interaction.ts`; the renderer only needs these shapes.
 */
export type Interaction =
    | { readonly kind: 'idle' }
    | {
          readonly kind: 'drawing';
          readonly vertices: readonly Vertex[];
          readonly pointer: Vertex | null;
          /** A hint is shown for this draft: a refused close (the next vertex takes it away, FR-007, changed 2026-12-03). */
          readonly hinted?: true;
      }
    | { readonly kind: 'dragging'; readonly id: string; readonly grab: Vertex; readonly delta: Vertex }
    | {
          readonly kind: 'rotating';
          readonly id: string;
          readonly startAngle: number;
          readonly startRotation: number;
          readonly rotation: number;
      }
    | {
          readonly kind: 'nudging';
          readonly id: string;
          readonly vertices: readonly Vertex[];
          readonly rotation: number;
          /** What the nudge started from: only its own changes are flushed, never a stale copy (e2e finding). */
          readonly startVertices: readonly Vertex[];
          readonly startRotation: number;
      };

/** What is under a press, found by the canvas — the top-most polygon first (FR-018). */
export type Hit =
    { readonly kind: 'handle' } | { readonly kind: 'polygon'; readonly id: string } | { readonly kind: 'empty' };

export type InteractionEvent =
    | { readonly type: 'pointerDown'; readonly pt: Vertex; readonly hit: Hit }
    | { readonly type: 'pointerMove'; readonly pt: Vertex; readonly shift: boolean }
    | { readonly type: 'pointerUp' }
    | { readonly type: 'doubleClick' }
    | { readonly type: 'key'; readonly key: string; readonly shift: boolean }
    | { readonly type: 'keyUp'; readonly key: string }
    | { readonly type: 'cancel' };

/** A fact for the component to pass on: to the store, the selection or the hint line. */
export type Emit =
    | { readonly type: 'drawn'; readonly vertices: readonly Vertex[] }
    | { readonly type: 'moved'; readonly id: string; readonly vertices: readonly Vertex[] }
    | { readonly type: 'rotated'; readonly id: string; readonly rotation: number }
    | { readonly type: 'select'; readonly id: string | null }
    | { readonly type: 'remove'; readonly id: string }
    /** `null` takes the hint away (FR-007, changed 2026-12-03). */
    | { readonly type: 'hint'; readonly text: string | null }
    | { readonly type: 'limit'; readonly limit: 'polygons' | 'vertices' };

/** What a transition may read: the limits, the view, the polygons of the image, its frame and the selection. */
export interface InteractionContext {
    readonly config: AnnotationsConfig;
    readonly view: View;
    readonly polygons: readonly Polygon[];
    readonly frame: Frame;
    readonly selectedId: string | null;
}

export interface Step {
    readonly state: Interaction;
    readonly emit: readonly Emit[];
}
