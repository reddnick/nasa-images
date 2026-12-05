import { InjectionToken } from '@angular/core';
import { MAX_POLYGON_VERTICES } from '@nasa-search/contracts';

/** One palette entry: a translucent fill and the solid outline of the same hue (FR-010). */
export interface PaletteColour {
    readonly fill: string;
    readonly stroke: string;
}

/**
 * Every limit and tolerance of the polygon-editor spec in one place
 * (docs/specs/annotations/polygon-editor/spec.md), so tests can shrink them
 * and the rest of the code never hard-codes a number. Tolerances are in
 * display pixels — the canvas divides them by its scale (FR-025).
 */
export interface AnnotationsConfig {
    /** FR-010: at least six distinct colours, assigned in turn; the reference shows amber, green and blue first. */
    readonly palette: readonly PaletteColour[];
    /** FR-011: an image refuses more polygons than this. */
    readonly maxPolygonsPerImage: number;
    /** FR-011: a polygon refuses more vertices than this. */
    readonly maxVertices: number;
    /** FR-007: a click this close to the first vertex closes the draft. */
    readonly closeTolerancePx: number;
    /** FR-008: a click this close to the previous vertex is ignored. */
    readonly minVertexDistancePx: number;
    /** FR-025: how far from a polygon or the handle a press still counts. */
    readonly hitTolerancePx: number;
    /** FR-020: the rotation handle sits this far above the centroid. */
    readonly handleOffsetPx: number;
    /** FR-021: with Shift held, the angle snaps to multiples of this. */
    readonly rotationSnapDeg: number;
    /** FR-031: arrow keys move the selection by this many image pixels. */
    readonly nudgePx: number;
    /** FR-031: … and by this many with Shift. */
    readonly nudgeFastPx: number;
    /** FR-031: `[` and `]` turn the selection by this many degrees. */
    readonly rotateStepDeg: number;
    /** FR-031: … and by this many with Shift. */
    readonly rotateFastDeg: number;
    /** FR-002: the area reserved for an image whose proportions are not known yet. */
    readonly fallbackAspect: number;
    /** FR-016: writes to storage are coalesced over this window. */
    readonly persistDebounceMs: number;
    /** FR-016: the storage key; the version suffix changes with the persisted shape. */
    readonly storageKey: string;
}

export const DEFAULT_ANNOTATIONS_CONFIG: AnnotationsConfig = {
    palette: [
        { fill: 'rgba(255, 193, 7, .35)', stroke: '#FFC107' }, // amber
        { fill: 'rgba(76, 175, 80, .35)', stroke: '#4CAF50' }, // green
        { fill: 'rgba(33, 150, 243, .35)', stroke: '#2196F3' }, // blue
        { fill: 'rgba(233, 30, 99, .35)', stroke: '#E91E63' }, // pink
        { fill: 'rgba(156, 39, 176, .35)', stroke: '#9C27B0' }, // purple
        { fill: 'rgba(0, 150, 136, .35)', stroke: '#009688' }, // teal
    ],
    maxPolygonsPerImage: 20,
    // The same limit the stored and synced polygons are checked against (FR-011, sync FR-026).
    maxVertices: MAX_POLYGON_VERTICES,
    closeTolerancePx: 8,
    minVertexDistancePx: 4,
    hitTolerancePx: 8,
    handleOffsetPx: 40,
    rotationSnapDeg: 15,
    nudgePx: 1,
    nudgeFastPx: 10,
    rotateStepDeg: 1,
    rotateFastDeg: 15,
    fallbackAspect: 4 / 3,
    persistDebounceMs: 250,
    storageKey: 'nasa-search.annotations.v1',
};

export const ANNOTATIONS_CONFIG = new InjectionToken<AnnotationsConfig>('ANNOTATIONS_CONFIG', {
    providedIn: 'root',
    factory: () => DEFAULT_ANNOTATIONS_CONFIG,
});
