import { AnnotationsConfig, PaletteColour } from '../../../../core/config/annotations-config.token';
import { Polygon, Vertex } from '../../data/annotation.models';
import { centroid, toDisplay, translate, View, worldVertices } from '../../data/geometry';

import { handleGrip, HANDLE_RADIUS } from './handle';
import { Interaction } from './interaction.models';

/** The part of `Path2D` the renderer builds; a real `Path2D` in the browser, a recording fake in tests. */
export interface PolygonPath {
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    closePath(): void;
}

/** The part of `CanvasRenderingContext2D` the renderer calls — nothing more, so a fake can record every call. */
export interface DrawingContext {
    fillStyle: string | CanvasGradient | CanvasPattern;
    strokeStyle: string | CanvasGradient | CanvasPattern;
    lineWidth: number;
    setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
    clearRect(x: number, y: number, width: number, height: number): void;
    setLineDash(segments: number[]): void;
    beginPath(): void;
    arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
    fill(path?: PolygonPath): void;
    stroke(path?: PolygonPath): void;
}

/** Everything one frame needs (plan § Rendering); the draft is the `drawing` interaction. */
export interface Scene {
    /** The image's polygons in draw order — the last one is on top. */
    readonly polygons: readonly Polygon[];
    readonly paths: PolygonPaths;
    readonly interaction: Interaction;
    readonly selectedId: string | null;
    readonly view: View;
    /** The canvas in CSS pixels; its backing store is this × `dpr`. */
    readonly size: { readonly width: number; readonly height: number };
    readonly dpr: number;
    readonly config: AnnotationsConfig;
}

type Drawing = Extract<Interaction, { kind: 'drawing' }>;

const OUTLINE_WIDTH = 2;
const SELECTED_OUTLINE_WIDTH = 3;
const VERTEX_RADIUS = 2.5; // a 5 px dot
const DRAFT_DASH = [6, 4];
const FULL_CIRCLE = 2 * Math.PI;

/**
 * Builds the on-screen outlines and keeps one `Path2D` per stored polygon,
 * rebuilt only when the polygon object or the view changes (FR-028). Store
 * updates are immutable, so a changed polygon is a new object and a new path;
 * the `WeakMap` lets the old one go with it.
 */
export class PolygonPaths {
    private readonly cache = new WeakMap<Polygon, { readonly view: View; readonly path: PolygonPath }>();
    private readonly createPath: () => PolygonPath;

    constructor(createPath: () => PolygonPath) {
        this.createPath = createPath;
    }

    /** The outline of a polygon at rest, from the cache when nothing changed. */
    pathFor(polygon: Polygon, view: View): PolygonPath {
        const cached = this.cache.get(polygon);
        if (cached && isSameView(cached.view, view)) return cached.path;
        const path = this.closed(worldVertices(polygon).map(vertex => toDisplay(vertex, view)));
        this.cache.set(polygon, { view, path });
        return path;
    }

    /** A closed outline for this frame only — a gesture preview or the draft's fill. */
    closed(points: readonly Vertex[]): PolygonPath {
        const path = this.open(points);
        path.closePath();
        return path;
    }

    /** An open polyline for this frame only — the draft and the handle line. */
    open(points: readonly Vertex[]): PolygonPath {
        const path = this.createPath();
        const [first, ...rest] = points;
        if (first) path.moveTo(first.x, first.y);
        for (const point of rest) path.lineTo(point.x, point.y);
        return path;
    }
}

/**
 * Draws one frame: every polygon's fill in stacking order (FR-010, FR-015), the outlines of the others, the
 * selection's outline, dots and handle above them all (FR-026, changed 2026-12-04), then the draft (FR-006).
 */
export function render(ctx: DrawingContext, scene: Scene): void {
    ctx.setTransform(scene.dpr, 0, 0, scene.dpr, 0, 0); // crisp on high-density displays (FR-028)
    ctx.clearRect(0, 0, scene.size.width, scene.size.height);
    let selection: Placed | null = null;
    for (const polygon of scene.polygons) {
        const placed = place(scene, polygon);
        fillPolygon(ctx, placed);
        if (polygon.id === scene.selectedId) selection = placed;
        else outlinePolygon(ctx, placed, OUTLINE_WIDTH);
    }
    if (selection) {
        outlinePolygon(ctx, selection, SELECTED_OUTLINE_WIDTH);
        drawHandle(ctx, scene, selection.points, selection.colour);
    }
    if (scene.interaction.kind === 'drawing') drawDraft(ctx, scene, scene.interaction);
}

/** A polygon where it is drawn this frame. */
interface Placed {
    readonly colour: PaletteColour;
    readonly points: readonly Vertex[];
    readonly path: PolygonPath;
}

function place(scene: Scene, polygon: Polygon): Placed {
    const live = livePosition(scene.interaction, polygon, scene.view);
    return {
        colour: paletteColour(scene.config, polygon.colorIndex),
        points: live ?? worldVertices(polygon).map(vertex => toDisplay(vertex, scene.view)),
        path: live ? scene.paths.closed(live) : scene.paths.pathFor(polygon, scene.view),
    };
}

function fillPolygon(ctx: DrawingContext, { colour, path }: Placed): void {
    ctx.fillStyle = colour.fill;
    ctx.fill(path);
}

function outlinePolygon(ctx: DrawingContext, { colour, path, points }: Placed, width: number): void {
    strokePath(ctx, path, colour.stroke, width);
    for (const point of points) fillCircle(ctx, point, VERTEX_RADIUS, colour.stroke);
}

/** Where a polygon is right now while a gesture moves or turns it, in display px; `null` when it is at rest. */
function livePosition(interaction: Interaction, polygon: Polygon, view: View): Vertex[] | null {
    if (!('id' in interaction) || interaction.id !== polygon.id) return null;
    const onScreen = (vertices: readonly Vertex[]): Vertex[] => vertices.map(vertex => toDisplay(vertex, view));
    switch (interaction.kind) {
        case 'dragging':
            return onScreen(translate(worldVertices(polygon), interaction.delta));
        case 'rotating':
            return onScreen(worldVertices({ vertices: polygon.vertices, rotation: interaction.rotation }));
        case 'nudging':
            return onScreen(worldVertices(interaction));
    }
}

/** A line from the centroid straight up to a circle the user can grab (FR-020). */
function drawHandle(ctx: DrawingContext, scene: Scene, points: readonly Vertex[], colour: PaletteColour): void {
    const centre = centroid(points);
    const grip = handleGrip(centre, scene.config.handleOffsetPx);
    strokePath(ctx, scene.paths.open([centre, grip]), colour.stroke, OUTLINE_WIDTH);
    fillCircle(ctx, grip, HANDLE_RADIUS, colour.stroke);
}

/** The open polyline, a dashed segment to the pointer and, from the second vertex on, a preview of the fill (FR-006). */
function drawDraft(ctx: DrawingContext, scene: Scene, draft: Drawing): void {
    const colour = paletteColour(scene.config, scene.polygons.length); // the colour the polygon will get (FR-010)
    const points = draft.vertices.map(vertex => toDisplay(vertex, scene.view));
    const pointer = draft.pointer ? toDisplay(draft.pointer, scene.view) : null;
    const last = points[points.length - 1];

    if (pointer && points.length >= 2) {
        ctx.fillStyle = colour.fill;
        ctx.fill(scene.paths.closed([...points, pointer]));
    }
    strokePath(ctx, scene.paths.open(points), colour.stroke, OUTLINE_WIDTH);
    if (pointer && last) {
        ctx.setLineDash(DRAFT_DASH);
        strokePath(ctx, scene.paths.open([last, pointer]), colour.stroke, OUTLINE_WIDTH);
        ctx.setLineDash([]);
    }
    for (const point of points) fillCircle(ctx, point, VERTEX_RADIUS, colour.stroke);
}

function strokePath(ctx: DrawingContext, path: PolygonPath, colour: string, width: number): void {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke(path);
}

function fillCircle(ctx: DrawingContext, centre: Vertex, radius: number, colour: string): void {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, radius, 0, FULL_CIRCLE);
    ctx.fill();
}

/** The palette repeats when an image has more polygons than colours (FR-010). */
function paletteColour(config: AnnotationsConfig, index: number): PaletteColour {
    const colour = config.palette[index % config.palette.length];
    if (!colour) throw new Error('ANNOTATIONS_CONFIG.palette must not be empty');
    return colour;
}

function isSameView(a: View, b: View): boolean {
    return a.scale === b.scale && a.offsetX === b.offsetX && a.offsetY === b.offsetY;
}
