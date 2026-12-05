import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { Polygon, Vertex } from '../../data/annotation.models';
import { centroid, toDisplay, translate, worldVertices } from '../../data/geometry';

import { DrawingContext, PolygonPath, PolygonPaths, render, Scene } from './canvas-renderer';
import { IDLE, Interaction } from './interaction';

/** The real browser context must satisfy the renderer's interface — checked at compile time, not at runtime. */
type Accepts<T extends DrawingContext> = T;
type _RealContextFits = Accepts<CanvasRenderingContext2D>;

class FakePath implements PolygonPath {
    readonly points: Vertex[] = [];
    isClosed = false;

    moveTo(x: number, y: number): void {
        this.points.push({ x, y });
    }

    lineTo(x: number, y: number): void {
        this.points.push({ x, y });
    }

    closePath(): void {
        this.isClosed = true;
    }
}

/** A polygon, preview or draft fill — always along a path. The dots and the handle are `circleFills`. */
interface Fill {
    readonly style: string;
    readonly path: FakePath;
}

interface Stroke {
    readonly style: string;
    readonly width: number;
    readonly dash: readonly number[];
    readonly path: FakePath;
}

/** Records what the renderer asks for, in order. */
class FakeContext implements DrawingContext {
    fillStyle = '';
    strokeStyle = '';
    lineWidth = 1;
    transform: number[] = [];
    cleared: number[] = [];
    dash: number[] = [];
    readonly arcs: { x: number; y: number; radius: number }[] = [];
    readonly fills: Fill[] = [];
    /** The colour of every `beginPath` + `arc` + `fill()` — one per dot and per handle. */
    readonly circleFills: string[] = [];
    readonly strokes: Stroke[] = [];

    setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        this.transform = [a, b, c, d, e, f];
    }

    clearRect(x: number, y: number, width: number, height: number): void {
        this.cleared = [x, y, width, height];
    }

    setLineDash(segments: number[]): void {
        this.dash = segments;
    }

    beginPath(): void {
        return undefined;
    }

    arc(x: number, y: number, radius: number): void {
        this.arcs.push({ x, y, radius });
    }

    fill(path?: PolygonPath): void {
        if (path === undefined) this.circleFills.push(this.fillStyle);
        else this.fills.push({ style: this.fillStyle, path: asFakePath(path) });
    }

    stroke(path?: PolygonPath): void {
        this.strokes.push({
            style: this.strokeStyle,
            width: this.lineWidth,
            dash: [...this.dash],
            path: asFakePath(path),
        });
    }
}

/** Every outline must come from the factory the scene was given — and a stroke always has one. */
function asFakePath(path: PolygonPath | undefined): FakePath {
    if (path instanceof FakePath) return path;
    throw new Error('the renderer drew a path it did not get from the factory');
}

const PALETTE = DEFAULT_ANNOTATIONS_CONFIG.palette;
const VIEW = { scale: 1, offsetX: 0, offsetY: 0 };

const SQUARE: readonly Vertex[] = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
    { x: 100, y: 200 },
];

const TRIANGLE: readonly Vertex[] = [
    { x: 10, y: 10 },
    { x: 60, y: 10 },
    { x: 30, y: 50 },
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

function scene(overrides: Partial<Scene> = {}): Scene {
    return {
        polygons: [],
        paths: new PolygonPaths(() => new FakePath()),
        interaction: IDLE,
        selectedId: null,
        view: VIEW,
        size: { width: 400, height: 300 },
        dpr: 1,
        config: DEFAULT_ANNOTATIONS_CONFIG,
        ...overrides,
    };
}

function draw(overrides: Partial<Scene> = {}): FakeContext {
    const ctx = new FakeContext();
    render(ctx, scene(overrides));
    return ctx;
}

function expectPoints(actual: readonly Vertex[] | undefined, expected: readonly Vertex[]): void {
    expect(actual).toHaveLength(expected.length);
    actual?.forEach((point, i) => {
        expect(point.x).toBeCloseTo(expected[i]?.x ?? NaN, 9);
        expect(point.y).toBeCloseTo(expected[i]?.y ?? NaN, 9);
    });
}

describe('render', () => {
    it('FR-028: the context is scaled by the device pixel ratio and cleared before anything is drawn', () => {
        const ctx = draw({ dpr: 2, polygons: [polygon('a')] });
        expect(ctx.transform).toEqual([2, 0, 0, 2, 0, 0]);
        expect(ctx.cleared).toEqual([0, 0, 400, 300]);
    });

    it('FR-010: every polygon is filled and outlined with the colour of its palette index, 2 px thin', () => {
        const ctx = draw({ polygons: [polygon('a'), polygon('b', { vertices: TRIANGLE, colorIndex: 1 })] });
        expect(ctx.fills.map(fill => fill.style)).toEqual([PALETTE[0]?.fill, PALETTE[1]?.fill]);
        expect(ctx.strokes.map(stroke => [stroke.style, stroke.width])).toEqual([
            [PALETTE[0]?.stroke, 2],
            [PALETTE[1]?.stroke, 2],
        ]);
    });

    it('FR-010: a colour index past the palette wraps around to its start', () => {
        const ctx = draw({ polygons: [polygon('a', { colorIndex: PALETTE.length + 1 })] });
        expect(ctx.fills[0]?.style).toBe(PALETTE[1]?.fill);
    });

    it('FR-010: a filled 5 px dot in the outline colour is drawn on every vertex', () => {
        const ctx = draw({ polygons: [polygon('a'), polygon('b', { vertices: TRIANGLE, colorIndex: 1 })] });
        expect(ctx.arcs).toHaveLength(SQUARE.length + TRIANGLE.length);
        expect(ctx.arcs.every(arc => arc.radius === 2.5)).toBe(true);
        expect(ctx.arcs.slice(0, 4).map(({ x, y }) => ({ x, y }))).toEqual(SQUARE);
        expect(ctx.circleFills).toEqual([
            ...Array<string>(4).fill(PALETTE[0]?.stroke ?? ''),
            ...Array<string>(3).fill(PALETTE[1]?.stroke ?? ''),
        ]);
    });

    it('FR-023: vertices reach the screen through the view — image px × scale + offset', () => {
        const view = { scale: 0.5, offsetX: 10, offsetY: 20 };
        const ctx = draw({ polygons: [polygon('a')], view });
        expectPoints(
            ctx.fills[0]?.path?.points,
            SQUARE.map(v => toDisplay(v, view)),
        );
    });

    it('FR-026: only the selected polygon gets a 3 px outline and the rotation handle', () => {
        const polygons = [polygon('a'), polygon('b', { vertices: TRIANGLE, colorIndex: 1 })];
        const unselected = draw({ polygons });
        expect(unselected.strokes.map(stroke => stroke.width)).toEqual([2, 2]);
        expect(unselected.arcs).toHaveLength(7);

        const ctx = draw({ polygons, selectedId: 'a' });
        expect(ctx.strokes.map(stroke => stroke.width)).toEqual([2, 3, 2]); // outline of b, then a's outline and handle line
        expect(ctx.arcs).toHaveLength(8);
        expect(ctx.arcs.at(-1)).toEqual({ x: 150, y: 150 - DEFAULT_ANNOTATIONS_CONFIG.handleOffsetPx, radius: 3.5 });
    });

    it('FR-026 (changed 2026-12-04): the selection is drawn above later polygons; the fills keep their order', () => {
        const palette = DEFAULT_ANNOTATIONS_CONFIG.palette;
        const polygons = [polygon('a'), polygon('b', { vertices: TRIANGLE, colorIndex: 1 })];
        const ctx = draw({ polygons, selectedId: 'a' });
        expect(ctx.fills.map(fill => fill.style)).toEqual([palette[0]?.fill, palette[1]?.fill]);
        const outlines = ctx.strokes.map(stroke => stroke.style);
        expect(outlines).toEqual([palette[1]?.stroke, palette[0]?.stroke, palette[0]?.stroke]);
        // b's three dots first, then a's four dots and its handle on top
        expect(ctx.circleFills).toEqual([...Array(3).fill(palette[1]?.stroke), ...Array(5).fill(palette[0]?.stroke)]);
    });

    it('FR-020: the handle line runs from the centroid straight up, in the polygon colour', () => {
        const ctx = draw({ polygons: [polygon('a', { colorIndex: 2 })], selectedId: 'a' });
        const handle = ctx.strokes[1];
        expect(handle?.style).toBe(PALETTE[2]?.stroke);
        expectPoints(handle?.path?.points, [
            { x: 150, y: 150 },
            { x: 150, y: 150 - DEFAULT_ANNOTATIONS_CONFIG.handleOffsetPx },
        ]);
        expect(handle?.path?.isClosed).toBe(false);
    });

    it('FR-028: the path of an unchanged polygon is reused across frames; a new object or a new view gets a new one', () => {
        const paths = new PolygonPaths(() => new FakePath());
        const a = polygon('a');
        const first = draw({ polygons: [a], paths }).fills[0]?.path;
        const second = draw({ polygons: [a], paths }).fills[0]?.path;
        expect(second).toBe(first);

        const rescaled = draw({ polygons: [a], paths, view: { ...VIEW, scale: 2 } }).fills[0]?.path;
        expect(rescaled).not.toBe(first);
        const replaced = draw({ polygons: [{ ...a }], paths }).fills[0]?.path;
        expect(replaced).not.toBe(first);
    });

    it('FR-018: a polygon being dragged is drawn at its previewed position and its cached path is left alone', () => {
        const paths = new PolygonPaths(() => new FakePath());
        const a = polygon('a');
        const atRest = draw({ polygons: [a], paths }).fills[0]?.path;
        const delta = { x: 20, y: 10 };
        const dragging: Interaction = { kind: 'dragging', id: 'a', grab: { x: 150, y: 150 }, delta };
        const ctx = draw({ polygons: [a], paths, interaction: dragging });
        expectPoints(ctx.fills[0]?.path?.points, translate(SQUARE, delta));
        expect(ctx.arcs.map(({ x, y }) => ({ x, y }))).toEqual(translate(SQUARE, delta));
        expect(draw({ polygons: [a], paths }).fills[0]?.path).toBe(atRest);
    });

    it('FR-020: a polygon being rotated is drawn at the live angle around its centroid', () => {
        const rotating: Interaction = {
            kind: 'rotating',
            id: 'a',
            startAngle: 0,
            startRotation: 0,
            rotation: Math.PI / 2,
        };
        const ctx = draw({ polygons: [polygon('a')], interaction: rotating, selectedId: 'a' });
        expectPoints(ctx.fills[0]?.path?.points, worldVertices({ vertices: SQUARE, rotation: Math.PI / 2 }));
        expect(ctx.arcs[4]).toEqual({ x: 150, y: 150 - DEFAULT_ANNOTATIONS_CONFIG.handleOffsetPx, radius: 3.5 });
    });

    it('FR-031: a polygon being nudged is drawn from its working copy', () => {
        const vertices = translate(SQUARE, { x: 0, y: -3 });
        const nudging: Interaction = {
            kind: 'nudging',
            id: 'a',
            vertices,
            rotation: 0.2,
            startVertices: SQUARE,
            startRotation: 0,
        };
        const ctx = draw({ polygons: [polygon('a'), polygon('b', { vertices: TRIANGLE })], interaction: nudging });
        expectPoints(ctx.fills[0]?.path?.points, worldVertices({ vertices, rotation: 0.2 }));
        expectPoints(ctx.fills[1]?.path?.points, TRIANGLE);
    });

    it('FR-006: the draft is an open polyline in the next palette colour with a dashed segment to the pointer', () => {
        const drawing: Interaction = { kind: 'drawing', vertices: TRIANGLE.slice(0, 2), pointer: { x: 30, y: 50 } };
        const ctx = draw({ polygons: [polygon('a'), polygon('b')], interaction: drawing });
        const [line, dashed] = ctx.strokes.slice(2);
        expect(line).toMatchObject({ style: PALETTE[2]?.stroke, width: 2, dash: [] });
        expectPoints(line?.path?.points, TRIANGLE.slice(0, 2));
        expect(line?.path?.isClosed).toBe(false);
        expect(dashed?.dash.length).toBeGreaterThan(0);
        expectPoints(dashed?.path?.points, [
            { x: 60, y: 10 },
            { x: 30, y: 50 },
        ]);
        expect(ctx.dash).toEqual([]); // the dash never leaks into the next frame
    });

    it('FR-006: a translucent preview of the fill appears once the draft has two vertices and a pointer', () => {
        const pointer = { x: 30, y: 50 };
        const one = draw({ interaction: { kind: 'drawing', vertices: TRIANGLE.slice(0, 1), pointer } });
        expect(one.fills).toHaveLength(0);

        const two = draw({ interaction: { kind: 'drawing', vertices: TRIANGLE.slice(0, 2), pointer } });
        expect(two.fills[0]?.style).toBe(PALETTE[0]?.fill);
        expectPoints(two.fills[0]?.path?.points, TRIANGLE);
        expect(two.fills[0]?.path?.isClosed).toBe(true);

        const noPointer = draw({ interaction: { kind: 'drawing', vertices: TRIANGLE.slice(0, 2), pointer: null } });
        expect(noPointer.fills).toHaveLength(0);
    });

    it('FR-006: the vertices of the draft get dots too, and a pointer-less draft has no dashed segment', () => {
        const ctx = draw({ interaction: { kind: 'drawing', vertices: TRIANGLE, pointer: null } });
        expect(ctx.arcs.map(({ x, y }) => ({ x, y }))).toEqual(TRIANGLE);
        expect(ctx.strokes.filter(stroke => stroke.dash.length > 0)).toHaveLength(0);
    });

    it('FR-026: an empty image with no draft draws nothing but still clears the canvas', () => {
        const ctx = draw();
        expect(ctx.cleared).toEqual([0, 0, 400, 300]);
        expect(ctx.fills).toHaveLength(0);
        expect(ctx.strokes).toHaveLength(0);
        expect(ctx.arcs).toHaveLength(0);
    });

    it('FR-020: the centroid used for the handle is the area centroid of the shape on screen', () => {
        const concave: Vertex[] = [
            { x: 0, y: 0 },
            { x: 200, y: 0 },
            { x: 200, y: 100 },
            { x: 100, y: 100 },
            { x: 100, y: 200 },
            { x: 0, y: 200 },
        ];
        const ctx = draw({ polygons: [polygon('a', { vertices: concave })], selectedId: 'a' });
        const c = centroid(concave);
        expect(ctx.arcs[6]).toEqual({ x: c.x, y: c.y - DEFAULT_ANNOTATIONS_CONFIG.handleOffsetPx, radius: 3.5 });
    });
});
