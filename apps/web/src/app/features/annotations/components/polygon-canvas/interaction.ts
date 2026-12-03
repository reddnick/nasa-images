import { MIN_POLYGON_VERTICES, Polygon, Vertex } from '../../data/annotation.models';
import {
    angleAt,
    bbox,
    centroid,
    clampDelta,
    distance,
    snap,
    toRadians,
    translate,
    worldVertices,
} from '../../data/geometry';

import { Emit, Hit, Interaction, InteractionContext, InteractionEvent, Step } from './interaction.models';

export type { Emit, Hit, Interaction, InteractionContext, InteractionEvent, Step } from './interaction.models';

type Drawing = Extract<Interaction, { kind: 'drawing' }>;
type Dragging = Extract<Interaction, { kind: 'dragging' }>;
type Rotating = Extract<Interaction, { kind: 'rotating' }>;
type Nudging = Extract<Interaction, { kind: 'nudging' }>;
type KeyEvent = Extract<InteractionEvent, { type: 'key' }>;

export const IDLE: Interaction = { kind: 'idle' };
export const HINT_THREE_POINTS = 'A polygon needs at least three points';

const ZERO: Vertex = { x: 0, y: 0 };
const ARROWS: Readonly<Record<string, Vertex>> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
};
const TURNS: Readonly<Record<string, number>> = { '[': -1, ']': 1 };

/**
 * The editor's gestures as a pure state machine (plan § Interaction state
 * machine): the next state and what became a fact (`emit`). The canvas
 * converts pointer positions to image pixels, hit-tests and renders; nothing
 * here touches the DOM, the store or Angular.
 */
export function step(state: Interaction, event: InteractionEvent, ctx: InteractionContext): Step {
    switch (state.kind) {
        case 'idle':
            return stepIdle(event, ctx);
        case 'drawing':
            return stepDrawing(state, event, ctx);
        case 'dragging':
            return stepDragging(state, event, ctx);
        case 'rotating':
            return stepRotating(state, event, ctx);
        case 'nudging':
            return stepNudging(state, event, ctx);
    }
}

const stay = (state: Interaction): Step => ({ state, emit: [] });
const isAbort = (event: InteractionEvent): boolean =>
    event.type === 'cancel' || (event.type === 'key' && event.key === 'Escape');

function stepIdle(event: InteractionEvent, ctx: InteractionContext): Step {
    if (event.type === 'pointerDown') return press(event.pt, event.hit, ctx);
    if (event.type !== 'key') return stay(IDLE);

    const selected = selectedPolygon(ctx);
    if (!selected) return stay(IDLE);
    if (event.key === 'Delete' || event.key === 'Backspace')
        return { state: IDLE, emit: [{ type: 'remove', id: selected.id }] }; // FR-027
    if (event.key === 'Escape') return { state: IDLE, emit: [{ type: 'select', id: null }] }; // FR-026
    const fresh: Nudging = {
        kind: 'nudging',
        id: selected.id,
        vertices: selected.vertices,
        rotation: selected.rotation,
        startVertices: selected.vertices,
        startRotation: selected.rotation,
    };
    return stay(nudge(fresh, event, ctx) ?? IDLE);
}

/** A press in idle: empty starts a draft (FR-006), a polygon selects and may drag (FR-018, FR-026), the handle rotates (FR-020). */
function press(pt: Vertex, hit: Hit, ctx: InteractionContext): Step {
    const select = (id: string | null): Emit[] => (id === ctx.selectedId ? [] : [{ type: 'select', id }]);
    switch (hit.kind) {
        case 'empty': {
            const atLimit = ctx.polygons.length >= ctx.config.maxPolygonsPerImage; // FR-011
            if (atLimit) return { state: IDLE, emit: [...select(null), { type: 'limit', limit: 'polygons' }] };
            return { state: { kind: 'drawing', vertices: [pt], pointer: null }, emit: select(null) };
        }
        case 'polygon':
            return { state: { kind: 'dragging', id: hit.id, grab: pt, delta: ZERO }, emit: select(hit.id) };
        case 'handle': {
            const selected = selectedPolygon(ctx);
            if (!selected) return stay(IDLE);
            const { id, rotation } = selected;
            const startAngle = angleAt(centroid(selected.vertices), pt);
            return stay({ kind: 'rotating', id, startAngle, startRotation: rotation, rotation });
        }
    }
}

function stepDrawing(state: Drawing, event: InteractionEvent, ctx: InteractionContext): Step {
    if (event.type === 'pointerDown') return addVertex(state, event.pt, ctx);
    if (event.type === 'pointerMove') return stay({ ...state, pointer: event.pt });
    if (event.type === 'doubleClick' || (event.type === 'key' && event.key === 'Enter')) return closeDraft(state);
    if (!isAbort(event)) return stay(state);
    // FR-009: a discarded draft takes its refusal or limit hint with it (QA re-test 4, 2026-12-04)
    return state.hinted ? { state: IDLE, emit: [{ type: 'hint', text: null }] } : stay(IDLE);
}

/** Presses anywhere add vertices while a draft is open, even over a polygon (FR-012). */
function addVertex(state: Drawing, pt: Vertex, ctx: InteractionContext): Step {
    const first = state.vertices[0];
    const last = state.vertices[state.vertices.length - 1];
    if (!first || !last) return stay({ kind: 'drawing', vertices: [pt], pointer: pt });

    const { scale } = ctx.view; // the tolerances are display px, the draft is image px (FR-025)
    if (distance(pt, last) <= ctx.config.minVertexDistancePx / scale) return stay(state); // FR-008
    // FR-007 (changed 2026-12-03, 2026-12-04): with a single vertex a press near it is an ordinary point, so
    // a second point may land close to the first; from two vertices it is a close — refused with the hint
    // below three (closeDraft adds nothing), so a third point never lands on top of the first.
    const isNearFirst = distance(pt, first) <= ctx.config.closeTolerancePx / scale;
    if (isNearFirst && state.vertices.length >= MIN_POLYGON_VERTICES - 1) return closeDraft(state);
    if (state.vertices.length >= ctx.config.maxVertices)
        return { state: { ...state, hinted: true }, emit: [{ type: 'limit', limit: 'vertices' }] };
    const grown: Drawing = { kind: 'drawing', vertices: [...state.vertices, pt], pointer: pt };
    // FR-011: the vertex that reaches the limit explains it, not only the refused one after it (QA re-test 4)
    if (grown.vertices.length >= ctx.config.maxVertices)
        return { state: { ...grown, hinted: true }, emit: [{ type: 'limit', limit: 'vertices' }] };
    return state.hinted ? { state: grown, emit: [{ type: 'hint', text: null }] } : stay(grown); // FR-007 (changed 2026-12-03)
}

function closeDraft(state: Drawing): Step {
    if (state.vertices.length < MIN_POLYGON_VERTICES)
        return { state: { ...state, hinted: true }, emit: [{ type: 'hint', text: HINT_THREE_POINTS }] };
    return { state: IDLE, emit: [{ type: 'drawn', vertices: state.vertices }] }; // FR-007, FR-013
}

function stepDragging(state: Dragging, event: InteractionEvent, ctx: InteractionContext): Step {
    const polygon = findPolygon(ctx, state.id);
    if (!polygon || isAbort(event)) return stay(IDLE);
    if (event.type === 'pointerMove') {
        const wanted = { x: event.pt.x - state.grab.x, y: event.pt.y - state.grab.y };
        return stay({ ...state, delta: clampDelta(bbox(worldVertices(polygon)), wanted, ctx.frame) }); // FR-019
    }
    if (event.type !== 'pointerUp') return stay(state);
    if (isZero(state.delta)) return stay(IDLE); // a click selects, it does not move (FR-013)
    return { state: IDLE, emit: [{ type: 'moved', id: state.id, vertices: translate(polygon.vertices, state.delta) }] };
}

function stepRotating(state: Rotating, event: InteractionEvent, ctx: InteractionContext): Step {
    const polygon = findPolygon(ctx, state.id);
    if (!polygon || isAbort(event)) return stay(IDLE);
    if (event.type === 'pointerMove') {
        const turned = state.startRotation + (angleAt(centroid(polygon.vertices), event.pt) - state.startAngle);
        const rotation = event.shift ? snap(turned, toRadians(ctx.config.rotationSnapDeg)) : turned; // FR-021
        return stay({ ...state, rotation });
    }
    if (event.type !== 'pointerUp') return stay(state);
    if (state.rotation === state.startRotation) return stay(IDLE);
    return { state: IDLE, emit: [{ type: 'rotated', id: state.id, rotation: state.rotation }] }; // FR-013
}

function stepNudging(state: Nudging, event: InteractionEvent, ctx: InteractionContext): Step {
    if (isAbort(event)) return stay(IDLE);
    if (event.type === 'key') return stay(nudge(state, event, ctx) ?? state);
    if (event.type !== 'keyUp' || !(event.key in ARROWS || event.key in TURNS)) return stay(state);
    return flushNudge(state, ctx);
}

/** One keyboard step applied to the working copy, or `undefined` when the key is not a nudge key (FR-031). */
function nudge(state: Nudging, event: KeyEvent, ctx: InteractionContext): Nudging | undefined {
    const arrow = ARROWS[event.key];
    if (arrow) {
        const px = event.shift ? ctx.config.nudgeFastPx : ctx.config.nudgePx;
        const delta = clampDelta(bbox(worldVertices(state)), { x: arrow.x * px, y: arrow.y * px }, ctx.frame); // FR-019
        return isZero(delta) ? state : { ...state, vertices: translate(state.vertices, delta) };
    }
    const turn = TURNS[event.key];
    if (turn === undefined) return undefined;
    const degrees = event.shift ? ctx.config.rotateFastDeg : ctx.config.rotateStepDeg;
    return { ...state, rotation: state.rotation + turn * toRadians(degrees) };
}

/**
 * The keys went up: whatever changed since they went down becomes a fact,
 * in one go (FR-013, FR-031). Compared with what this nudge started from,
 * not with the polygon now in the context: a key pressed before the store
 * caught up with the previous nudge must not send the old copy back.
 */
function flushNudge(state: Nudging, ctx: InteractionContext): Step {
    if (!findPolygon(ctx, state.id)) return stay(IDLE);
    const emit: Emit[] = [];
    if (state.vertices !== state.startVertices) emit.push({ type: 'moved', id: state.id, vertices: state.vertices });
    if (state.rotation !== state.startRotation) emit.push({ type: 'rotated', id: state.id, rotation: state.rotation });
    return { state: IDLE, emit };
}

function selectedPolygon(ctx: InteractionContext): Polygon | undefined {
    return ctx.selectedId === null ? undefined : findPolygon(ctx, ctx.selectedId);
}

function findPolygon(ctx: InteractionContext, id: string): Polygon | undefined {
    return ctx.polygons.find(polygon => polygon.id === id);
}

function isZero(delta: Vertex): boolean {
    return delta.x === 0 && delta.y === 0;
}
