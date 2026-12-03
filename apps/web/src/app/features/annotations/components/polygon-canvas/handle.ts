import { Vertex } from '../../data/annotation.models';

/** The knob's radius in displayed pixels (a 7 px circle; fingers get a wider hit area in `hit-test.ts`). */
export const HANDLE_RADIUS = 3.5;

/**
 * Where the rotation handle's knob is, in displayed pixels (FR-020): the
 * handle offset above the centre — or the same distance below it when the
 * knob would not fit above, so a polygon near the top edge can still be
 * turned by pointer or finger (QA re-test 2, 2026-12-03). The renderer and
 * the hit-test both ask here, so what is drawn is what can be grabbed.
 */
export function handleGrip(centre: Vertex, offsetPx: number): Vertex {
    const above = centre.y - offsetPx;
    return above - HANDLE_RADIUS >= 0 ? { x: centre.x, y: above } : { x: centre.x, y: centre.y + offsetPx };
}
