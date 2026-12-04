import { AnnotationsConfig } from '../../../../core/config/annotations-config.token';
import { Polygon, Vertex } from '../../data/annotation.models';
import { centroid, distance, pointInPolygon, toDisplay, toImage, View, worldVertices } from '../../data/geometry';

import { handleGrip } from './handle';
import { Hit } from './interaction.models';

/** The handle is at least this wide for fingers (plan § Components, Touch), whatever the hit tolerance. */
const HANDLE_GRIP_PX = 7;

/**
 * What is under a press, in image pixels (FR-018, FR-020, FR-025): the
 * selected polygon's rotation handle first, then the polygons from the top
 * of the stack down. Edges count within `hitTolerancePx` *displayed* pixels,
 * so small polygons stay usable on a small display.
 */
export function hitTest(
    point: Vertex,
    polygons: readonly Polygon[],
    selectedId: string | null,
    view: View,
    config: Pick<AnnotationsConfig, 'hitTolerancePx' | 'handleOffsetPx'>,
): Hit {
    const tolerance = config.hitTolerancePx / view.scale;
    const selected = polygons.find(polygon => polygon.id === selectedId);
    if (selected) {
        // Where the knob is drawn (display px), brought back to image px.
        const grip = toImage(
            handleGrip(toDisplay(centroid(worldVertices(selected)), view), config.handleOffsetPx),
            view,
        );
        if (distance(point, grip) <= Math.max(tolerance, HANDLE_GRIP_PX / view.scale)) return { kind: 'handle' };
    }
    for (let index = polygons.length - 1; index >= 0; index--) {
        const polygon = polygons[index];
        if (!polygon) continue;
        const outline = worldVertices(polygon);
        if (pointInPolygon(point, outline) || distanceToOutline(point, outline) <= tolerance) {
            return { kind: 'polygon', id: polygon.id };
        }
    }
    return { kind: 'empty' };
}

function distanceToOutline(point: Vertex, outline: readonly Vertex[]): number {
    let nearest = Infinity;
    outline.forEach((start, index) => {
        const end = outline[(index + 1) % outline.length] ?? start;
        nearest = Math.min(nearest, distanceToSegment(point, start, end));
    });
    return nearest;
}

function distanceToSegment(point: Vertex, start: Vertex, end: Vertex): number {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return distance(point, start);
    const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
    return distance(point, { x: start.x + t * dx, y: start.y + t * dy });
}
