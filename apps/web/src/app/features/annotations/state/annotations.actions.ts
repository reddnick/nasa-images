import { createActionGroup, props } from '@ngrx/store';

import { AnnotatedImage, Polygon, Vertex } from '../data/annotation.models';

/** A polygon as the editor closes it; the reducer gives it its rotation, colour and place in the stack. */
export interface NewPolygon {
    readonly id: string;
    readonly imageId: string;
    readonly vertices: readonly Vertex[];
    readonly createdAt: number;
}

/** Events of the polygon editor (ADR-0002, polygon-editor plan § Actions) — one per finished gesture. */
export const annotationsActions = createActionGroup({
    source: 'Annotations',
    events: {
        /** Restored from the browser profile (FR-016, FR-017). */
        Hydrated: props<{ images: readonly AnnotatedImage[]; polygons: readonly Polygon[] }>(),
        /** The viewer opened an image; its frame is known when the search result had dimensions (FR-001, FR-002). */
        'Viewer Opened': props<{ image: AnnotatedImage | { readonly id: string } }>(),
        /** The picture loaded and its natural size is the authority for the frame (FR-002, FR-023, FR-024). */
        'Frame Measured': props<{ imageId: string; width: number; height: number }>(),
        /** A polygon was closed (FR-007, FR-013). */
        'Polygon Added': props<{ polygon: NewPolygon }>(),
        /** A drag ended (FR-018, FR-019). */
        'Polygon Moved': props<{ id: string; vertices: readonly Vertex[] }>(),
        /** A rotation ended (FR-020). */
        'Polygon Rotated': props<{ id: string; rotation: number }>(),
        /** The selected polygon was deleted (FR-027). */
        'Polygon Removed': props<{ id: string }>(),
        /** The user asked to remove every polygon of an image; the confirmClear effect asks first (FR-027). */
        'Clear Requested': props<{ imageId: string }>(),
        /** Every polygon of one image was removed, after a confirmation (FR-027). */
        'Image Cleared': props<{ imageId: string }>(),
    },
});
