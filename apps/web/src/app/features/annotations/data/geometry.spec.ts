import { Vertex } from './annotation.models';
import {
    angleAt,
    bbox,
    centroid,
    clampDelta,
    distance,
    normaliseAngle,
    pointInPolygon,
    rotatePoint,
    snap,
    toDisplay,
    toImage,
    toRadians,
    translate,
    worldVertices,
} from './geometry';

const SQUARE: readonly Vertex[] = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 200 },
    { x: 100, y: 200 },
];

const TRIANGLE: readonly Vertex[] = [
    { x: 0, y: 0 },
    { x: 6, y: 0 },
    { x: 0, y: 3 },
];

/** An L: a 2×1 bar with a 1×1 block on top of its left half — area 3, area centroid (5/6, 5/6), vertex mean (1, 1). */
const L_SHAPE: readonly Vertex[] = [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 2, y: 1 },
    { x: 1, y: 1 },
    { x: 1, y: 2 },
    { x: 0, y: 2 },
];

function expectClose(actual: Vertex, expected: Vertex, digits = 9): void {
    expect(actual.x).toBeCloseTo(expected.x, digits);
    expect(actual.y).toBeCloseTo(expected.y, digits);
}

/** Every side and both diagonals of a quadrilateral, in order. */
function sidesAndDiagonals([a, b, c, d]: readonly Vertex[]): number[] {
    if (!a || !b || !c || !d) throw new Error('expected four vertices');
    return [distance(a, b), distance(b, c), distance(c, d), distance(d, a), distance(a, c), distance(b, d)];
}

describe('centroid', () => {
    it('FR-020: the centroid of a triangle is the mean of its vertices', () => {
        expectClose(centroid(TRIANGLE), { x: 2, y: 1 });
    });

    it('FR-020: the centroid of a concave polygon is the centre of its area, not the mean of its vertices', () => {
        expectClose(centroid(L_SHAPE), { x: 5 / 6, y: 5 / 6 });
    });

    it('FR-020: the winding direction does not change the centroid', () => {
        expectClose(centroid([...L_SHAPE].reverse()), centroid(L_SHAPE));
    });

    it('FR-022: collinear vertices (no area) fall back to the vertex mean so rotation still has a centre', () => {
        const line: Vertex[] = [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
            { x: 2, y: 2 },
        ];
        expectClose(centroid(line), { x: 1, y: 1 });
    });

    it('FR-020: a self-crossing outline with no area turns around the vertex mean, even when rounding leaves a sliver of area', () => {
        // A 42-point zigzag on a 4000×3000 image drawn there and back along the same 22 points (QA re-test 3, 2026-12-04).
        // Its area is zero, but the rounded shoelace sum is not, and its "area centre" landed at y = -585, above the image.
        const there: Vertex[] = [
            [37, 50],
            [285.5, 515.8],
            [534.1, 1913.2],
            [782.6, 1342.2],
            [1031.2, 1702.8],
            [1279.7, 95],
            [1528.2, 2318.8],
            [1776.8, 2574.2],
            [2025.3, 861.2],
            [2273.9, 79.8],
            [2522.4, 230],
            [2770.9, 1311.8],
            [3019.5, 425.2],
            [3268, 470.2],
            [3516.6, 1446.8],
            [3765.1, 455],
            [113.6, 394.8],
            [362.2, 1266.2],
            [610.7, 169.2],
            [859.3, 2903.8],
            [1107.8, 770],
            [1356.3, 2467.8],
        ].map(([x = 0, y = 0]) => ({ x, y }));
        const zigzag = [...there, ...there.slice(1, -1).reverse()];
        const mean = zigzag.reduce((sum, v) => ({ x: sum.x + v.x / zigzag.length, y: sum.y + v.y / zigzag.length }), {
            x: 0,
            y: 0,
        });
        expectClose(centroid(zigzag), mean);
    });

    it('FR-020: a thin but real polygon still turns around the centre of its area', () => {
        const sliver: Vertex[] = [
            { x: 0, y: 0 },
            { x: 3000, y: 0 },
            { x: 3000, y: 0.01 },
            { x: 1000, y: 0.01 },
        ];
        // A trapezoid: 3000 wide at the bottom, 2000 at the top — its area centre (1733.3) is left of the vertex mean (1750).
        expect(centroid(sliver).x).toBeCloseTo(1733.33, 1);
    });
});

describe('rotatePoint and worldVertices', () => {
    it('FR-022: a quarter turn around the origin takes (1, 0) to (0, 1) — y grows downwards on a canvas', () => {
        expectClose(rotatePoint({ x: 1, y: 0 }, { x: 0, y: 0 }, Math.PI / 2), { x: 0, y: 1 });
    });

    it('FR-022: a rotation of zero leaves the vertices where they are', () => {
        expect(worldVertices({ vertices: SQUARE, rotation: 0 })).toEqual(SQUARE);
    });

    it('FR-022: rotating does not move the centroid (within 1e-9) at any angle', () => {
        for (const rotation of [0.3, toRadians(37), Math.PI / 2, -2.1, Math.PI, 7]) {
            expectClose(centroid(worldVertices({ vertices: L_SHAPE, rotation })), centroid(L_SHAPE));
        }
    });

    it('FR-022: a square stays a square at 37° — four equal sides and two equal diagonals', () => {
        const [s1, s2, s3, s4, d1, d2] = sidesAndDiagonals(
            worldVertices({ vertices: SQUARE, rotation: toRadians(37) }),
        );
        for (const side of [s1, s2, s3, s4]) expect(side).toBeCloseTo(100, 9);
        expect(d1).toBeCloseTo(100 * Math.SQRT2, 9);
        expect(d2).toBeCloseTo(100 * Math.SQRT2, 9);
    });

    it('FR-024: the rotated square keeps its shape on a 2:1 frame shown at any size (uniform scale)', () => {
        const view = { scale: 600 / 2000, offsetX: 0, offsetY: 0 };
        const shown = worldVertices({ vertices: SQUARE, rotation: toRadians(37) }).map(v => toDisplay(v, view));
        const [s1, s2, s3, s4, d1, d2] = sidesAndDiagonals(shown);
        for (const side of [s1, s2, s3, s4]) expect(side).toBeCloseTo(30, 9);
        expect(d1).toBeCloseTo(30 * Math.SQRT2, 9);
        expect(d2).toBeCloseTo(30 * Math.SQRT2, 9);
    });
});

describe('bbox', () => {
    it('FR-019: the bounding box is the minimum and maximum of each axis', () => {
        expect(bbox(worldVertices({ vertices: L_SHAPE, rotation: 0 }))).toEqual({ minX: 0, minY: 0, maxX: 2, maxY: 2 });
        expect(bbox(TRIANGLE)).toEqual({ minX: 0, minY: 0, maxX: 6, maxY: 3 });
    });
});

describe('translate', () => {
    it('FR-018: shifts every vertex by the delta into a new array, leaving the input untouched', () => {
        const moved = translate(TRIANGLE, { x: 10, y: -5 });
        expect(moved).toEqual([
            { x: 10, y: -5 },
            { x: 16, y: -5 },
            { x: 10, y: -2 },
        ]);
        expect(moved).not.toBe(TRIANGLE);
        expect(TRIANGLE[0]).toEqual({ x: 0, y: 0 });
    });
});

describe('clampDelta', () => {
    const box = bbox(SQUARE); // 100 … 200 on both axes
    const frame = { width: 300, height: 250 };

    it('FR-019: a move that keeps every vertex inside the image is unchanged', () => {
        expect(clampDelta(box, { x: 50, y: -50 }, frame)).toEqual({ x: 50, y: -50 });
    });

    it('FR-019: a move past the left edge stops at the edge', () => {
        expect(clampDelta(box, { x: -150, y: 0 }, frame)).toEqual({ x: -100, y: 0 });
    });

    it('FR-019: a move past the right edge stops at the edge', () => {
        expect(clampDelta(box, { x: 150, y: 0 }, frame)).toEqual({ x: 100, y: 0 });
    });

    it('FR-019: a move past the top edge stops at the edge', () => {
        expect(clampDelta(box, { x: 0, y: -150 }, frame)).toEqual({ x: 0, y: -100 });
    });

    it('FR-019: a move past the bottom edge stops at the edge', () => {
        expect(clampDelta(box, { x: 0, y: 150 }, frame)).toEqual({ x: 0, y: 50 });
    });

    describe('a polygon that rotation pushed partly outside (FR-019, changed 2026-12-04)', () => {
        // 23 px above the top edge, as a quarter turn near the top leaves it (QA re-test 5)
        const above = { minX: 100, minY: -23, maxX: 200, maxY: 80 };

        it('FR-019: a move further out is refused, not turned into a jump the other way', () => {
            expect(clampDelta(above, { x: 0, y: -1 }, frame)).toEqual({ x: 0, y: 0 });
            expect(clampDelta(above, { x: 0, y: -40 }, frame)).toEqual({ x: 0, y: 0 });
        });

        it('FR-019: a move back in goes exactly as far as asked', () => {
            expect(clampDelta(above, { x: 0, y: 1 }, frame)).toEqual({ x: 0, y: 1 });
            expect(clampDelta(above, { x: 0, y: 40 }, frame)).toEqual({ x: 0, y: 40 });
        });

        it('FR-019: the other axis still moves freely up to its edges', () => {
            expect(clampDelta(above, { x: -1, y: 0 }, frame)).toEqual({ x: -1, y: 0 });
            expect(clampDelta(above, { x: 150, y: 0 }, frame)).toEqual({ x: 100, y: 0 });
        });

        it('FR-019: a polygon out on both sides of one axis does not move along it', () => {
            const wide = { minX: -10, minY: 0, maxX: 310, maxY: 100 };
            expect(clampDelta(wide, { x: -5, y: 0 }, frame)).toEqual({ x: 0, y: 0 });
            expect(clampDelta(wide, { x: 5, y: 0 }, frame)).toEqual({ x: 0, y: 0 });
        });
    });

    it('FR-019: a diagonal move is clamped on each axis on its own', () => {
        expect(clampDelta(box, { x: -300, y: 300 }, frame)).toEqual({ x: -100, y: 50 });
    });
});

describe('angleAt', () => {
    it('FR-020: the angle of a point seen from the centre — right is 0, below is π/2, above is -π/2', () => {
        const centre = { x: 10, y: 10 };
        expect(angleAt(centre, { x: 20, y: 10 })).toBeCloseTo(0, 9);
        expect(angleAt(centre, { x: 10, y: 20 })).toBeCloseTo(Math.PI / 2, 9);
        expect(angleAt(centre, { x: 10, y: 0 })).toBeCloseTo(-Math.PI / 2, 9);
    });
});

describe('snap', () => {
    const step = toRadians(15);

    it('FR-021: snaps to the nearest multiple of 15° — 16° → 15°, 23° → 30°, -16° → -15°', () => {
        expect(snap(toRadians(16), step)).toBeCloseTo(toRadians(15), 9);
        expect(snap(toRadians(23), step)).toBeCloseTo(toRadians(30), 9);
        expect(snap(toRadians(-16), step)).toBeCloseTo(toRadians(-15), 9);
    });

    it('FR-021: a multiple of the step is already snapped', () => {
        expect(snap(toRadians(45), step)).toBeCloseTo(toRadians(45), 9);
    });

    it('FR-021: a step of zero leaves the angle as it is', () => {
        expect(snap(0.4, 0)).toBe(0.4);
    });
});

describe('distance', () => {
    it('FR-007, FR-008: the Euclidean distance (3-4-5)', () => {
        expect(distance({ x: 1, y: 1 }, { x: 4, y: 5 })).toBe(5);
    });
});

describe('pointInPolygon', () => {
    it('FR-026: a point inside a triangle is in, one outside is out', () => {
        expect(pointInPolygon({ x: 1, y: 1 }, TRIANGLE)).toBe(true);
        expect(pointInPolygon({ x: 5, y: 2 }, TRIANGLE)).toBe(false);
    });

    it('FR-018: the notch of a concave polygon is outside, the rest is inside', () => {
        expect(pointInPolygon({ x: 1.5, y: 1.5 }, L_SHAPE)).toBe(false);
        expect(pointInPolygon({ x: 0.5, y: 1.5 }, L_SHAPE)).toBe(true);
        expect(pointInPolygon({ x: 1.5, y: 0.5 }, L_SHAPE)).toBe(true);
    });

    it('FR-026: a rotated polygon contains the points of its rotated shape', () => {
        const rotated = worldVertices({ vertices: SQUARE, rotation: Math.PI / 4 });
        expect(pointInPolygon({ x: 150, y: 150 }, rotated)).toBe(true);
        expect(pointInPolygon({ x: 102, y: 102 }, rotated)).toBe(false); // a corner of the unrotated square
    });

    it('FR-026: fewer than three points contain nothing', () => {
        expect(pointInPolygon({ x: 0, y: 0 }, [])).toBe(false);
        expect(pointInPolygon({ x: 1, y: 1 }, [{ x: 1, y: 1 }])).toBe(false);
    });
});

describe('toImage and toDisplay', () => {
    it('FR-023: toDisplay maps image pixels through the scale and the offset', () => {
        expect(toDisplay({ x: 100, y: 50 }, { scale: 0.5, offsetX: 10, offsetY: 20 })).toEqual({ x: 60, y: 45 });
    });

    it('FR-025: toImage inverts toDisplay at scales 0.25 … 3 within 1e-9', () => {
        const point = { x: 123.456, y: 78.9 };
        for (const scale of [0.25, 0.5, 1, 1.5, 2, 3]) {
            const view = { scale, offsetX: 7, offsetY: -3 };
            expectClose(toImage(toDisplay(point, view), view), point);
            expectClose(toDisplay(toImage(point, view), view), point);
        }
    });
});

describe('toRadians', () => {
    it('FR-021: 180° is π and 15° is π/12', () => {
        expect(toRadians(180)).toBe(Math.PI);
        expect(toRadians(15)).toBeCloseTo(Math.PI / 12, 12);
    });
});

describe('normaliseAngle', () => {
    it('FR-020, FR-022: any angle lands in (-π, π] without changing the direction it points to', () => {
        for (const [input, expected] of [
            [0, 0],
            [Math.PI, Math.PI],
            [-Math.PI, Math.PI],
            [(3 * Math.PI) / 2, -Math.PI / 2],
            [-(3 * Math.PI) / 2, Math.PI / 2],
            [7 * Math.PI, Math.PI],
            [0.3 + 4 * Math.PI, 0.3],
        ] as const) {
            expect(normaliseAngle(input)).toBeCloseTo(expected, 12);
        }
    });
});

describe('sync bounds (owner 2026-12-04): what the editor stores stays within what the account accepts', () => {
    it('sync FR-026: a normalised rotation is in (−π, π], at most a hair above π', () => {
        for (let step = -4000; step <= 4000; step += 1) {
            const angle = normaliseAngle(step * 0.0123 + (step % 7) * Math.PI);
            expect(angle).toBeGreaterThan(-Math.PI);
            expect(angle).toBeLessThanOrEqual(Math.PI + 1e-9);
        }
        expect(normaliseAngle(-Math.PI)).toBe(Math.PI);
    });

    it('sync FR-026: rotated any way and moved as far as the editor lets it, every stored vertex stays within the frame grown by its diagonal', () => {
        const frame = { width: 400, height: 300 };
        const diagonal = Math.hypot(frame.width, frame.height);
        // A thin sliver from corner to corner: the most a vertex can be from the centre.
        const drawn: Vertex[] = [
            { x: 0, y: 0 },
            { x: 400, y: 300 },
            { x: 399, y: 300 },
        ];
        for (let degrees = 0; degrees < 360; degrees += 5) {
            const rotation = normaliseAngle(toRadians(degrees));
            for (const wanted of [
                { x: -1e6, y: -1e6 },
                { x: 1e6, y: 1e6 },
                { x: -1e6, y: 1e6 },
                { x: 1e6, y: -1e6 },
            ]) {
                const world = bbox(worldVertices({ vertices: drawn, rotation }));
                const stored = translate(drawn, clampDelta(world, wanted, frame));
                for (const vertex of stored) {
                    expect(vertex.x).toBeGreaterThanOrEqual(-diagonal);
                    expect(vertex.x).toBeLessThanOrEqual(frame.width + diagonal);
                    expect(vertex.y).toBeGreaterThanOrEqual(-diagonal);
                    expect(vertex.y).toBeLessThanOrEqual(frame.height + diagonal);
                }
            }
        }
    });
});
