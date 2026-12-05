import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { Polygon, Vertex } from '../../data/annotation.models';

import { hitTest } from './hit-test';

const polygon = (id: string, vertices: readonly Vertex[], order: number, rotation = 0): Polygon => ({
    id,
    imageId: 'A',
    vertices,
    rotation,
    colorIndex: 0,
    order,
    createdAt: 0,
    changedAt: 0,
});
const square = (x: number, y: number, size: number): Vertex[] => [
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size },
];
const BOTTOM = polygon('bottom', square(100, 100, 100), 0);
const TOP = polygon('top', square(150, 150, 100), 1);
const POLYGONS = [BOTTOM, TOP];
const ONE_TO_ONE = { scale: 1, offsetX: 0, offsetY: 0 };
const config = DEFAULT_ANNOTATIONS_CONFIG;

describe('hitTest', () => {
    it('FR-018: where polygons overlap, the one drawn last is hit', () => {
        expect(hitTest({ x: 175, y: 175 }, POLYGONS, null, ONE_TO_ONE, config)).toEqual({ kind: 'polygon', id: 'top' });
        expect(hitTest({ x: 120, y: 120 }, POLYGONS, null, ONE_TO_ONE, config)).toEqual({
            kind: 'polygon',
            id: 'bottom',
        });
        expect(hitTest({ x: 20, y: 20 }, POLYGONS, null, ONE_TO_ONE, config)).toEqual({ kind: 'empty' });
    });

    it('FR-025: a press just outside an edge still hits, within the tolerance in displayed pixels', () => {
        const outside = { x: 100 - (config.hitTolerancePx - 1), y: 150 };
        expect(hitTest(outside, [BOTTOM], null, ONE_TO_ONE, config)).toEqual({ kind: 'polygon', id: 'bottom' });
        const tooFar = { x: 100 - (config.hitTolerancePx + 1), y: 150 };
        expect(hitTest(tooFar, [BOTTOM], null, ONE_TO_ONE, config)).toEqual({ kind: 'empty' });
    });

    it('FR-025: the tolerance is in displayed pixels, so it shrinks in image pixels on a large display', () => {
        const twice = { scale: 2, offsetX: 0, offsetY: 0 };
        // 6 image px outside = 12 displayed px: beyond an 8 px tolerance.
        expect(hitTest({ x: 94, y: 150 }, [BOTTOM], null, twice, config)).toEqual({ kind: 'empty' });
        expect(hitTest({ x: 97, y: 150 }, [BOTTOM], null, twice, config)).toEqual({ kind: 'polygon', id: 'bottom' });
    });

    it('FR-020, FR-026: the handle of the selected polygon sits above its centroid and wins over the polygons', () => {
        const grip = { x: 150, y: 150 - config.handleOffsetPx };
        expect(hitTest(grip, POLYGONS, 'bottom', ONE_TO_ONE, config)).toEqual({ kind: 'handle' });
        // Without a selection the same point is just inside the bottom square.
        expect(hitTest(grip, POLYGONS, null, ONE_TO_ONE, config)).toEqual({ kind: 'polygon', id: 'bottom' });
    });

    it('FR-022: a rotated polygon is hit where it is drawn, not where its unrotated vertices are', () => {
        const turned = polygon('turned', square(100, 100, 100), 0, Math.PI / 4);
        // The rotated square reaches ~70.7 px left of its centre (150, 150); the unrotated one stops at 100.
        expect(hitTest({ x: 85, y: 150 }, [turned], null, ONE_TO_ONE, config)).toEqual({
            kind: 'polygon',
            id: 'turned',
        });
        expect(hitTest({ x: 105, y: 105 }, [turned], null, ONE_TO_ONE, config)).toEqual({ kind: 'empty' });
    });

    it('QA re-test 2 (FR-020): near the top edge the handle is found below the centre, where it is drawn', () => {
        const nearTop = polygon('near-top', square(100, 0, 30), 0);
        const below = { x: 115, y: 15 + config.handleOffsetPx };
        expect(hitTest(below, [nearTop], 'near-top', ONE_TO_ONE, config)).toEqual({ kind: 'handle' });
    });
});
