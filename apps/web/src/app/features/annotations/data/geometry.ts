import { Frame, Polygon, Vertex } from './annotation.models';

/**
 * The pure maths of the editor (plan § Geometry). Everything is in image
 * pixels except the two view conversions at the end; nothing here knows
 * about the canvas, the store or Angular.
 */

export interface Bbox {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
}

/** How image pixels map onto the canvas: `display = image × scale + offset`, `scale = displayWidth / frameWidth` (FR-023). */
export interface View {
    readonly scale: number;
    readonly offsetX: number;
    readonly offsetY: number;
}

/**
 * A polygon whose shoelace sum is this small a share of the sum of its terms' sizes has no area: its
 * terms cancel out (collinear vertices, or an outline drawn there and back), and what is left is rounding.
 * Relative, because the rounding grows with the image size (QA re-test 3, 2026-12-04).
 */
const NO_AREA_SHARE = 1e-9;

export function toRadians(degrees: number): number {
    return (degrees * Math.PI) / 180;
}

/**
 * The centre of the polygon's area (shoelace formula) — what it turns
 * around (FR-020, FR-022). Collinear vertices have no area and fall back to
 * the mean of the vertices, and so does a self-crossing outline whose parts
 * cancel out, so a degenerate polygon still has a centre.
 */
export function centroid(vertices: readonly Vertex[]): Vertex {
    let doubleArea = 0;
    let termSizes = 0;
    let sumX = 0;
    let sumY = 0;
    forEachEdge(vertices, (a, b) => {
        const cross = a.x * b.y - b.x * a.y;
        doubleArea += cross;
        termSizes += Math.abs(cross);
        sumX += (a.x + b.x) * cross;
        sumY += (a.y + b.y) * cross;
    });
    if (Math.abs(doubleArea) <= termSizes * NO_AREA_SHARE) return mean(vertices);
    const factor = 3 * doubleArea; // 6 × the signed area
    return { x: sumX / factor, y: sumY / factor };
}

export function rotatePoint(point: Vertex, centre: Vertex, angle: number): Vertex {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const dx = point.x - centre.x;
    const dy = point.y - centre.y;
    return { x: centre.x + dx * cos - dy * sin, y: centre.y + dx * sin + dy * cos };
}

/** Where the vertices are on the image once the polygon's rotation is applied around its centroid (FR-022, FR-024). */
export function worldVertices(polygon: Pick<Polygon, 'vertices' | 'rotation'>): Vertex[] {
    if (polygon.rotation === 0) return [...polygon.vertices];
    const centre = centroid(polygon.vertices);
    return polygon.vertices.map(vertex => rotatePoint(vertex, centre, polygon.rotation));
}

export function bbox(points: readonly Vertex[]): Bbox {
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

export function translate(vertices: readonly Vertex[], delta: Vertex): Vertex[] {
    return vertices.map(vertex => ({ x: vertex.x + delta.x, y: vertex.y + delta.y }));
}

/** Shrinks a move so the (rotated) bounding box ends no further outside `[0, width] × [0, height]` than it starts (FR-019). */
export function clampDelta(worldBbox: Bbox, delta: Vertex, frame: Frame): Vertex {
    // A rotation may leave a vertex outside (spec Edge Cases). A move then never takes it further out than it
    // was, and moves back in exactly as asked — no jump inside (FR-019, changed 2026-12-04, QA re-test 5).
    return {
        x: clamp(delta.x, Math.min(0, -worldBbox.minX), Math.max(0, frame.width - worldBbox.maxX)),
        y: clamp(delta.y, Math.min(0, -worldBbox.minY), Math.max(0, frame.height - worldBbox.maxY)),
    };
}

/** The direction of `point` seen from `centre`, as `atan2` gives it: right is 0, below is π/2 on a canvas (FR-020). */
export function angleAt(centre: Vertex, point: Vertex): number {
    return Math.atan2(point.y - centre.y, point.x - centre.x);
}

/** An angle in `(-π, π]` pointing the same way (FR-020, FR-022) — how rotations are stored. */
export function normaliseAngle(angle: number): number {
    const turn = 2 * Math.PI;
    const wrapped = angle - turn * Math.floor((angle + Math.PI) / turn);
    // -π itself (or a hair above it, after floating point) is the same direction as π, which is kept.
    return wrapped <= -Math.PI + 1e-12 ? wrapped + turn : wrapped;
}

/** The nearest multiple of `stepRad` (FR-021); a step of zero snaps to nothing. */
export function snap(angle: number, stepRad: number): number {
    if (stepRad <= 0) return angle;
    return Math.round(angle / stepRad) * stepRad;
}

export function distance(a: Vertex, b: Vertex): number {
    return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Ray casting: a point is inside when a ray to the right crosses the outline an odd number of times (FR-018, FR-026). */
export function pointInPolygon(point: Vertex, points: readonly Vertex[]): boolean {
    if (points.length < 3) return false;
    let inside = false;
    forEachEdge(points, (a, b) => {
        const straddlesRay = a.y > point.y !== b.y > point.y;
        if (straddlesRay && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    });
    return inside;
}

export function toImage(point: Vertex, view: View): Vertex {
    return { x: (point.x - view.offsetX) / view.scale, y: (point.y - view.offsetY) / view.scale };
}

export function toDisplay(point: Vertex, view: View): Vertex {
    return { x: point.x * view.scale + view.offsetX, y: point.y * view.scale + view.offsetY };
}

/** Visits every edge of the closed outline, the last one running from the final vertex back to the first. */
function forEachEdge(points: readonly Vertex[], visit: (from: Vertex, to: Vertex) => void): void {
    let previous = points[points.length - 1];
    if (!previous) return;
    for (const current of points) {
        visit(previous, current);
        previous = current;
    }
}

function mean(vertices: readonly Vertex[]): Vertex {
    if (vertices.length === 0) return { x: 0, y: 0 };
    const sum = vertices.reduce((total, vertex) => ({ x: total.x + vertex.x, y: total.y + vertex.y }), { x: 0, y: 0 });
    return { x: sum.x / vertices.length, y: sum.y / vertices.length };
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}
