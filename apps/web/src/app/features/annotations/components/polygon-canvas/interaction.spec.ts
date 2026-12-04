import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { Polygon, Vertex } from '../../data/annotation.models';
import { angleAt, centroid, toRadians, translate } from '../../data/geometry';

import {
    Emit,
    HINT_THREE_POINTS,
    Hit,
    IDLE,
    Interaction,
    InteractionContext,
    InteractionEvent,
    step,
} from './interaction';

const FRAME = { width: 400, height: 300 };
const VIEW = { scale: 1, offsetX: 0, offsetY: 0 };

/** A 100 px square at (100, 100) … (200, 200), centroid (150, 150). */
const SQUARE: readonly Vertex[] = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
    { x: 100, y: 200 },
];

function polygon(id: string, overrides: Partial<Polygon> = {}): Polygon {
    return {
        id,
        imageId: 'img',
        vertices: SQUARE,
        rotation: 0,
        colorIndex: 0,
        order: 0,
        createdAt: 0,
        changedAt: 0,
        ...overrides,
    };
}

function context(overrides: Partial<InteractionContext> = {}): InteractionContext {
    return {
        config: DEFAULT_ANNOTATIONS_CONFIG,
        view: VIEW,
        polygons: [],
        frame: FRAME,
        selectedId: null,
        ...overrides,
    };
}

const down = (pt: Vertex, hit: Hit = { kind: 'empty' }): InteractionEvent => ({ type: 'pointerDown', pt, hit });
const move = (pt: Vertex, shift = false): InteractionEvent => ({ type: 'pointerMove', pt, shift });
const up: InteractionEvent = { type: 'pointerUp' };
const doubleClick: InteractionEvent = { type: 'doubleClick' };
const cancel: InteractionEvent = { type: 'cancel' };
const key = (name: string, shift = false): InteractionEvent => ({ type: 'key', key: name, shift });
const keyUp = (name: string): InteractionEvent => ({ type: 'keyUp', key: name });
const onPolygon = (id: string): Hit => ({ kind: 'polygon', id });
const onHandle: Hit = { kind: 'handle' };

interface Run {
    readonly state: Interaction;
    readonly emits: readonly Emit[];
}

/** Feeds the events one after the other and collects everything emitted on the way. */
function run(events: readonly InteractionEvent[], ctx: InteractionContext, start: Interaction = IDLE): Run {
    const emits: Emit[] = [];
    let state = start;
    for (const event of events) {
        const next = step(state, event, ctx);
        state = next.state;
        emits.push(...next.emit);
    }
    return { state, emits };
}

/** Three points well apart: pressed one after the other they make a valid triangle draft. */
const TRIANGLE_VERTICES: readonly Vertex[] = [
    { x: 10, y: 10 },
    { x: 60, y: 10 },
    { x: 30, y: 50 },
];
const TRIANGLE_PRESSES = TRIANGLE_VERTICES.map(pt => down(pt));

describe('step — idle', () => {
    it('FR-006: a press on an empty area starts a draft with that one vertex', () => {
        const { state, emits } = run([down({ x: 10, y: 10 })], context());
        expect(state).toEqual({ kind: 'drawing', vertices: [{ x: 10, y: 10 }], pointer: null });
        expect(emits).toEqual([]);
    });

    it('FR-026: a press on an empty area clears the selection and starts a draft', () => {
        const { state, emits } = run([down({ x: 10, y: 10 })], context({ polygons: [polygon('a')], selectedId: 'a' }));
        expect(state.kind).toBe('drawing');
        expect(emits).toEqual([{ type: 'select', id: null }]);
    });

    it('FR-026: a press inside a polygon selects it (and may become a drag)', () => {
        const { state, emits } = run([down({ x: 150, y: 150 }, onPolygon('a'))], context({ polygons: [polygon('a')] }));
        expect(state).toEqual({ kind: 'dragging', id: 'a', grab: { x: 150, y: 150 }, delta: { x: 0, y: 0 } });
        expect(emits).toEqual([{ type: 'select', id: 'a' }]);
    });

    it('FR-026: pressing the polygon that is already selected does not select it again', () => {
        const ctx = context({ polygons: [polygon('a')], selectedId: 'a' });
        expect(run([down({ x: 150, y: 150 }, onPolygon('a'))], ctx).emits).toEqual([]);
    });

    it('FR-011: with 20 polygons on the image a press on an empty area is refused with a limit, not a draft', () => {
        const polygons = Array.from({ length: 20 }, (_, i) => polygon(`p${i}`));
        const { state, emits } = run([down({ x: 10, y: 10 })], context({ polygons, selectedId: 'p3' }));
        expect(state).toBe(IDLE);
        expect(emits).toEqual([
            { type: 'select', id: null },
            { type: 'limit', limit: 'polygons' },
        ]);
    });

    it('FR-020: a press on the handle of the selected polygon starts rotating around its centroid', () => {
        const ctx = context({ polygons: [polygon('a', { rotation: 0.5 })], selectedId: 'a' });
        const { state } = run([down({ x: 150, y: 110 }, onHandle)], ctx);
        expect(state).toEqual({
            kind: 'rotating',
            id: 'a',
            startAngle: angleAt(centroid(SQUARE), { x: 150, y: 110 }),
            startRotation: 0.5,
            rotation: 0.5,
        });
    });

    it('FR-020: a press on the handle with nothing selected does nothing', () => {
        const { state, emits } = run([down({ x: 150, y: 110 }, onHandle)], context({ polygons: [polygon('a')] }));
        expect(state).toBe(IDLE);
        expect(emits).toEqual([]);
    });

    it('FR-027: Delete and Backspace remove the selected polygon', () => {
        const ctx = context({ polygons: [polygon('a')], selectedId: 'a' });
        expect(run([key('Delete')], ctx).emits).toEqual([{ type: 'remove', id: 'a' }]);
        expect(run([key('Backspace')], ctx).emits).toEqual([{ type: 'remove', id: 'a' }]);
        expect(run([key('Delete')], context()).emits).toEqual([]);
    });

    it('FR-026: Escape with a selection deselects; without one it emits nothing so the dialog may close', () => {
        expect(run([key('Escape')], context({ polygons: [polygon('a')], selectedId: 'a' })).emits).toEqual([
            { type: 'select', id: null },
        ]);
        expect(run([key('Escape')], context()).emits).toEqual([]);
    });

    it('FR-006: a move, a release, a double-click or a lost capture without a press changes nothing', () => {
        const { state, emits } = run([move({ x: 5, y: 5 }), up, doubleClick, cancel, keyUp('ArrowUp')], context());
        expect(state).toBe(IDLE);
        expect(emits).toEqual([]);
    });
});

describe('step — drawing', () => {
    it('FR-006: every press adds a vertex and the pointer follows the moves', () => {
        const { state } = run([...TRIANGLE_PRESSES, move({ x: 40, y: 40 })], context());
        expect(state).toEqual({
            kind: 'drawing',
            vertices: [
                { x: 10, y: 10 },
                { x: 60, y: 10 },
                { x: 30, y: 50 },
            ],
            pointer: { x: 40, y: 40 },
        });
    });

    it('FR-008: a press within 4 display px of the previous vertex is ignored', () => {
        const { state } = run([down({ x: 10, y: 10 }), down({ x: 14, y: 10 }), down({ x: 20, y: 10 })], context());
        expect(state).toMatchObject({
            vertices: [
                { x: 10, y: 10 },
                { x: 20, y: 10 },
            ],
        });
    });

    it('FR-008, FR-025: the tolerance is divided by the scale so it stays 4 px on screen', () => {
        const ctx = context({ view: { scale: 0.5, offsetX: 0, offsetY: 0 } }); // 4 px on screen = 8 image px
        const { state } = run([down({ x: 10, y: 10 }), down({ x: 17, y: 10 }), down({ x: 30, y: 10 })], ctx);
        expect(state).toMatchObject({
            vertices: [
                { x: 10, y: 10 },
                { x: 30, y: 10 },
            ],
        });
    });

    it('FR-007, FR-013: a press within 8 display px of the first vertex closes a draft of three or more vertices', () => {
        const { state, emits } = run([...TRIANGLE_PRESSES, down({ x: 16, y: 14 })], context());
        expect(state).toBe(IDLE);
        expect(emits).toEqual([{ type: 'drawn', vertices: TRIANGLE_VERTICES }]);
    });

    it('FR-007 (changed 2026-12-03): with a single vertex, a press near it — beyond 4 px, within 8 px — adds a second vertex, not a refused close', () => {
        const { state, emits } = run([down({ x: 10, y: 10 }), down({ x: 16, y: 10 })], context());
        expect(state).toMatchObject({
            kind: 'drawing',
            vertices: [
                { x: 10, y: 10 },
                { x: 16, y: 10 },
            ],
        });
        expect(emits).toEqual([]);
    });

    it('FR-007 (changed 2026-12-04): with two vertices, a press on the first — or within 8 px of it — adds nothing and shows the three-points hint', () => {
        const two = run([down({ x: 10, y: 10 }), down({ x: 60, y: 10 })], context());
        for (const pt of [
            { x: 10, y: 10 },
            { x: 16, y: 10 },
        ]) {
            const refused = run([down(pt)], context(), two.state);
            expect(refused.state).toMatchObject({
                kind: 'drawing',
                vertices: [
                    { x: 10, y: 10 },
                    { x: 60, y: 10 },
                ],
                hinted: true,
            });
            expect(refused.emits).toEqual([{ type: 'hint', text: HINT_THREE_POINTS }]);
        }
    });

    it('FR-007 (changed 2026-12-04): after the refused press a third vertex clears the hint, and a press on the first then closes', () => {
        const refused = run([down({ x: 10, y: 10 }), down({ x: 60, y: 10 }), down({ x: 12, y: 12 })], context());
        const third = run([down({ x: 30, y: 50 })], context(), refused.state);
        expect(third.state).toMatchObject({ kind: 'drawing', vertices: TRIANGLE_VERTICES });
        expect(third.emits).toEqual([{ type: 'hint', text: null }]);
        const closed = run([down({ x: 10, y: 14 })], context(), third.state);
        expect(closed.state).toBe(IDLE);
        expect(closed.emits).toEqual([{ type: 'drawn', vertices: TRIANGLE_VERTICES }]);
    });

    it('FR-007 (changed 2026-12-03): the three-points hint goes away when the next vertex is added', () => {
        const refused = run([down({ x: 10, y: 10 }), key('Enter')], context());
        expect(refused.emits).toEqual([{ type: 'hint', text: HINT_THREE_POINTS }]);
        const next = run([down({ x: 60, y: 10 })], context(), refused.state);
        expect(next.state).toMatchObject({
            kind: 'drawing',
            vertices: [
                { x: 10, y: 10 },
                { x: 60, y: 10 },
            ],
        });
        expect(next.emits).toEqual([{ type: 'hint', text: null }]);
        // Only once: the hint is gone, further vertices have nothing to take away.
        expect(run([down({ x: 30, y: 50 })], context(), next.state).emits).toEqual([]);
    });

    it('FR-007 (changed 2026-12-03): a press ignored as too close (FR-008) leaves the hint in place', () => {
        const refused = run([down({ x: 10, y: 10 }), doubleClick], context());
        expect(run([down({ x: 12, y: 10 })], context(), refused.state).emits).toEqual([]);
    });

    it('FR-007: a double-click closes a draft of three or more vertices, and hints with fewer', () => {
        expect(run([...TRIANGLE_PRESSES, doubleClick], context()).emits).toMatchObject([{ type: 'drawn' }]);
        const short = run([down({ x: 10, y: 10 }), doubleClick], context());
        expect(short.state.kind).toBe('drawing');
        expect(short.emits).toEqual([{ type: 'hint', text: HINT_THREE_POINTS }]);
    });

    it('FR-007: Enter closes a draft of three or more vertices, and hints with fewer', () => {
        expect(run([...TRIANGLE_PRESSES, key('Enter')], context()).emits).toMatchObject([{ type: 'drawn' }]);
        expect(run([down({ x: 10, y: 10 }), key('Enter')], context()).emits).toEqual([
            { type: 'hint', text: HINT_THREE_POINTS },
        ]);
    });

    it('FR-009 (changed 2026-12-03): Escape discards the draft without emitting anything — the viewer stays open', () => {
        const { state, emits } = run([...TRIANGLE_PRESSES, key('Escape')], context());
        expect(state).toBe(IDLE);
        expect(emits).toEqual([]);
    });

    it('FR-009: a lost pointer capture (cancel) discards the draft too', () => {
        expect(run([...TRIANGLE_PRESSES, cancel], context()).state).toBe(IDLE);
    });

    it('FR-012: while a draft is open, a press inside an existing polygon adds a vertex instead of moving it', () => {
        const ctx = context({ polygons: [polygon('a')] });
        const { state, emits } = run([down({ x: 10, y: 10 }), down({ x: 150, y: 150 }, onPolygon('a'))], ctx);
        expect(state).toMatchObject({
            kind: 'drawing',
            vertices: [
                { x: 10, y: 10 },
                { x: 150, y: 150 },
            ],
        });
        expect(emits).toEqual([]);
    });

    it('FR-011: a press beyond the vertex limit is refused with a limit and the draft is unchanged', () => {
        const ctx = context({ config: { ...DEFAULT_ANNOTATIONS_CONFIG, maxVertices: 3 } });
        const { state, emits } = run([...TRIANGLE_PRESSES, down({ x: 90, y: 90 })], ctx);
        expect(state).toMatchObject({ kind: 'drawing', vertices: TRIANGLE_VERTICES });
        // the third vertex reaches the limit and says so; the refused fourth says it again (QA re-test 4)
        expect(emits).toEqual([
            { type: 'limit', limit: 'vertices' },
            { type: 'limit', limit: 'vertices' },
        ]);
    });

    it('FR-006: a release or an unrelated key leaves the draft as it is', () => {
        const drawing = run(TRIANGLE_PRESSES, context()).state;
        expect(run([up, key('a'), keyUp('Enter')], context(), drawing).state).toBe(drawing);
    });
});

describe('step — dragging', () => {
    const ctx = context({ polygons: [polygon('a')] });
    const grab = down({ x: 150, y: 150 }, onPolygon('a'));

    it('FR-018, FR-013: the polygon follows the pointer and its new vertices are emitted once, on release', () => {
        const during = run([grab, move({ x: 170, y: 160 })], ctx);
        expect(during.state).toMatchObject({ kind: 'dragging', delta: { x: 20, y: 10 } });
        expect(during.emits).toEqual([{ type: 'select', id: 'a' }]);

        const { state, emits } = run([up], ctx, during.state);
        expect(state).toBe(IDLE);
        expect(emits).toEqual([{ type: 'moved', id: 'a', vertices: translate(SQUARE, { x: 20, y: 10 }) }]);
    });

    it('FR-013: a press and release without a move is a selection, not a move', () => {
        expect(run([grab, up], ctx).emits).toEqual([{ type: 'select', id: 'a' }]);
    });

    it('FR-019: the drag is clamped so every vertex stays inside the image', () => {
        const { state } = run([grab, move({ x: 0, y: 500 })], ctx);
        expect(state).toMatchObject({ delta: { x: -100, y: 100 } });
    });

    it('FR-019: the clamp uses the rotated outline, not the stored vertices', () => {
        const turned = context({ polygons: [polygon('a', { rotation: Math.PI / 4 })] });
        const { state } = run([grab, move({ x: 0, y: 150 })], turned);
        if (state.kind !== 'dragging') throw new Error('expected a drag');
        expect(state.delta.x).toBeCloseTo(-(150 - 50 * Math.SQRT2), 9); // the rotated square reaches 50√2 from its centre
        expect(state.delta.y).toBe(0);
    });

    it('FR-018: the polygon the hit names — the top-most, found by the canvas — is the one that moves', () => {
        const stacked = context({ polygons: [polygon('below'), polygon('above', { order: 1 })] });
        const { emits } = run([down({ x: 150, y: 150 }, onPolygon('above')), move({ x: 160, y: 150 }), up], stacked);
        expect(emits).toMatchObject([
            { type: 'select', id: 'above' },
            { type: 'moved', id: 'above' },
        ]);
    });

    it('FR-018: Escape or a lost capture during a drag puts the polygon back without emitting', () => {
        for (const abort of [key('Escape'), cancel]) {
            const { state, emits } = run([grab, move({ x: 170, y: 160 }), abort, up], ctx);
            expect(state).toBe(IDLE);
            expect(emits).toEqual([{ type: 'select', id: 'a' }]);
        }
    });
});

describe('step — rotating', () => {
    const ctx = context({ polygons: [polygon('a')], selectedId: 'a' });
    const grabHandle = down({ x: 150, y: 110 }, onHandle); // straight above the centroid (150, 150)

    it('FR-020, FR-013: the polygon turns with the pointer around its centroid and the angle is emitted on release', () => {
        const during = run([grabHandle, move({ x: 190, y: 150 })], ctx); // a quarter turn clockwise
        expect(during.state).toMatchObject({ kind: 'rotating', rotation: expect.closeTo(Math.PI / 2, 9) });
        expect(during.emits).toEqual([]);

        const { state, emits } = run([up], ctx, during.state);
        expect(state).toBe(IDLE);
        expect(emits).toMatchObject([{ type: 'rotated', id: 'a', rotation: expect.closeTo(Math.PI / 2, 9) }]);
    });

    it('FR-020: the rotation continues from the angle the polygon already has', () => {
        const turned = context({ polygons: [polygon('a', { rotation: 0.5 })], selectedId: 'a' });
        const { state } = run([grabHandle, move({ x: 190, y: 150 })], turned);
        expect(state).toMatchObject({ rotation: expect.closeTo(0.5 + Math.PI / 2, 9) });
    });

    it('FR-021: with Shift held the angle snaps to multiples of 15°', () => {
        const at16deg = { x: 150 + 40 * Math.sin(toRadians(16)), y: 150 - 40 * Math.cos(toRadians(16)) };
        expect(run([grabHandle, move(at16deg)], ctx).state).toMatchObject({
            rotation: expect.closeTo(toRadians(16), 9),
        });
        expect(run([grabHandle, move(at16deg, true)], ctx).state).toMatchObject({
            rotation: expect.closeTo(toRadians(15), 9),
        });
    });

    it('FR-013: releasing the handle without turning emits nothing', () => {
        expect(run([grabHandle, up], ctx).emits).toEqual([]);
    });

    it('FR-020: Escape or a lost capture abandons the rotation without emitting', () => {
        for (const abort of [key('Escape'), cancel]) {
            const { state, emits } = run([grabHandle, move({ x: 190, y: 150 }), abort, up], ctx);
            expect(state).toBe(IDLE);
            expect(emits).toEqual([]);
        }
    });
});

describe('step — nudging with the keyboard', () => {
    const ctx = context({ polygons: [polygon('a')], selectedId: 'a' });

    it('FR-031: arrow keys move the selection by one image pixel, ten with Shift, flushed as one move on keyup', () => {
        const held = run([key('ArrowRight'), key('ArrowRight'), key('ArrowDown', true)], ctx);
        expect(held.state).toMatchObject({ kind: 'nudging', id: 'a', vertices: translate(SQUARE, { x: 2, y: 10 }) });
        expect(held.emits).toEqual([]);

        const { state, emits } = run([keyUp('ArrowDown')], ctx, held.state);
        expect(state).toBe(IDLE);
        expect(emits).toEqual([{ type: 'moved', id: 'a', vertices: translate(SQUARE, { x: 2, y: 10 }) }]);
    });

    it('FR-031: [ and ] turn the selection by 1°, 15° with Shift, flushed as one rotation on keyup', () => {
        const { state, emits } = run([key(']'), key(']'), key('[', true), keyUp('[')], ctx);
        expect(state).toBe(IDLE);
        expect(emits).toMatchObject([{ type: 'rotated', id: 'a', rotation: expect.closeTo(toRadians(-13), 9) }]);
    });

    it('FR-031: a move and a turn in one go are flushed as both', () => {
        const { emits } = run([key('ArrowUp'), key(']'), keyUp(']')], ctx);
        expect(emits).toMatchObject([
            { type: 'moved', id: 'a', vertices: translate(SQUARE, { x: 0, y: -1 }) },
            { type: 'rotated', id: 'a' },
        ]);
    });

    it('FR-031 (e2e finding): a turn that starts before the store caught up with a move never sends the old vertices back', () => {
        const moved = run([key('ArrowRight', true), keyUp('ArrowRight')], ctx);
        expect(moved.emits).toEqual([{ type: 'moved', id: 'a', vertices: translate(SQUARE, { x: 10, y: 0 }) }]);
        // `]` arrives while the canvas still holds the old polygon; its keyup arrives after the store updated.
        const turning = run([key(']')], ctx);
        const caughtUp = context({
            polygons: [polygon('a', { vertices: translate(SQUARE, { x: 10, y: 0 }) })],
            selectedId: 'a',
        });
        const { emits } = run([keyUp(']')], caughtUp, turning.state);
        expect(emits).toMatchObject([{ type: 'rotated', id: 'a' }]);
        expect(emits.some(emit => emit.type === 'moved')).toBe(false);
    });

    it('FR-019: a nudge past the image edge is clamped and an unmoved polygon emits nothing', () => {
        const atEdge = context({
            polygons: [polygon('a', { vertices: translate(SQUARE, { x: -100, y: 0 }) })],
            selectedId: 'a',
        });
        const { state, emits } = run([key('ArrowLeft'), key('ArrowLeft', true), keyUp('ArrowLeft')], atEdge);
        expect(state).toBe(IDLE);
        expect(emits).toEqual([]);
    });

    it('FR-031: the keyup of another key (Shift) does not flush the nudge', () => {
        const { state, emits } = run([key('ArrowRight', true), keyUp('Shift')], ctx);
        expect(state.kind).toBe('nudging');
        expect(emits).toEqual([]);
    });

    it('FR-031: Escape abandons the nudge without emitting', () => {
        const { state, emits } = run([key('ArrowRight'), key('Escape'), keyUp('ArrowRight')], ctx);
        expect(state).toBe(IDLE);
        expect(emits).toEqual([]);
    });

    it('FR-031: without a selection the nudge keys do nothing', () => {
        const { state, emits } = run([key('ArrowRight'), key(']'), keyUp(']')], context({ polygons: [polygon('a')] }));
        expect(state).toBe(IDLE);
        expect(emits).toEqual([]);
    });
});

describe('limit and hint follow the draft (QA re-test 4, 2026-12-04)', () => {
    /** 49 points along a zigzag, every one well away from the first and from its neighbour. */
    const FORTY_NINE: readonly Vertex[] = Array.from({ length: 49 }, (_, i) => ({ x: 20 + i * 7, y: i % 2 ? 40 : 20 }));
    const drawing = (vertices: readonly Vertex[], hinted?: true): Interaction =>
        hinted ? { kind: 'drawing', vertices, pointer: null, hinted } : { kind: 'drawing', vertices, pointer: null };

    it('FR-011: the vertex that reaches the limit explains it at once, not only the refused one after it', () => {
        const { state, emits } = run([down({ x: 380, y: 280 })], context(), drawing(FORTY_NINE));
        expect(state.kind === 'drawing' && state.vertices.length).toBe(DEFAULT_ANNOTATIONS_CONFIG.maxVertices);
        expect(emits).toEqual([{ type: 'limit', limit: 'vertices' }]);
    });

    it('FR-009, FR-011: discarding a draft that shows a limit or a refusal takes the hint away', () => {
        const { state, emits } = run([down({ x: 380, y: 280 }), key('Escape')], context(), drawing(FORTY_NINE));
        expect(state).toEqual(IDLE);
        expect(emits.at(-1)).toEqual({ type: 'hint', text: null });
        expect(run([cancel], context(), drawing(TRIANGLE_VERTICES.slice(0, 2), true)).emits).toEqual([
            { type: 'hint', text: null },
        ]);
    });

    it('FR-009: discarding a draft with no hint emits nothing', () => {
        expect(run([key('Escape')], context(), drawing(TRIANGLE_VERTICES.slice(0, 2))).emits).toEqual([]);
    });
});
