/** A polygon closes with at least this many vertices (FR-007); the upper limit is `ANNOTATIONS_CONFIG.maxVertices`. */
export { MIN_POLYGON_VERTICES } from './annotations.schemas';

/** A point in image pixels — the coordinate system of every polygon, whatever the display size (FR-023). */
export interface Vertex {
    readonly x: number;
    readonly y: number;
}

/** The natural size of the viewer image in pixels; vertices live in `[0, width] × [0, height]` (FR-019, FR-023). */
export interface Frame {
    readonly width: number;
    readonly height: number;
}

/** A closed polygon drawn over one image (spec Key Entities). */
export interface Polygon {
    /** `IdGenerator.next()`, the entity key (FR-013). */
    readonly id: string;
    /** NASA `nasa_id` of the image — the stable identity polygons are keyed by (FR-014). */
    readonly imageId: string;
    /** 3–50 points in image px, unrotated, in insertion order (FR-007, FR-011, FR-023). */
    readonly vertices: readonly Vertex[];
    /** Radians, normalised to `(-π, π]`, around the area centroid of `vertices` (FR-020, FR-022). */
    readonly rotation: number;
    /** `0 … palette.length − 1`, assigned in turn (FR-010). */
    readonly colorIndex: number;
    /** Draw order within the image; the last drawn is on top and moves first (FR-015, FR-018). */
    readonly order: number;
    /** Epoch milliseconds, set when the polygon closes. */
    readonly createdAt: number;
    /**
     * Epoch milliseconds of the last close, move or rotation (sync FR-006: the
     * 20 most recently changed stay). Saved data without it reads `createdAt`.
     */
    readonly changedAt: number;
}

/** An image of the library with the frame its polygons refer to; the URL and title come from the search result (FR-014). */
export interface AnnotatedImage {
    /** NASA `nasa_id`, the entity key. */
    readonly id: string;
    /** Natural width in px, > 0 (FR-023, FR-024). */
    readonly frameWidth: number;
    /** Natural height in px, > 0. */
    readonly frameHeight: number;
    /** The search result's title, 1–500 characters — the name sync messages use (sync FR-007). */
    readonly title?: string;
}
