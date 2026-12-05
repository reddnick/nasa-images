import { describe, expect, it } from 'vitest';

import {
    MAX_IMAGE_TITLE_LENGTH,
    MAX_POLYGON_VERTICES,
    MIN_POLYGON_VERTICES,
    persistedAnnotationsSchema,
    persistedImageSchema,
    persistedPolygonSchema,
} from './index.js';

const IMAGE = { id: 'PIA12235', frameWidth: 1024, frameHeight: 768 };

function polygon(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: 'p1',
        imageId: IMAGE.id,
        vertices: square(),
        rotation: 0,
        colorIndex: 0,
        order: 0,
        createdAt: 1_764_763_200_000,
        ...overrides,
    };
}

function square(): { x: number; y: number }[] {
    return [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
    ];
}

function vertices(count: number): { x: number; y: number }[] {
    return Array.from({ length: count }, (_, i) => ({ x: i, y: i * 2 }));
}

describe('annotations persisted schemas', () => {
    it('FR-026: data saved before sync (no title, no changedAt) still loads unchanged', () => {
        const parsed = persistedAnnotationsSchema.parse({ version: 1, images: [IMAGE], polygons: [polygon()] });
        expect(parsed).toEqual({ version: 1, images: [IMAGE], polygons: [polygon()] });
    });

    it('FR-006: a polygon keeps its changedAt', () => {
        expect(persistedPolygonSchema.parse(polygon({ changedAt: 1_764_850_000_000 }))).toMatchObject({
            changedAt: 1_764_850_000_000,
        });
    });

    it('FR-007: an image keeps a title of 1–500 characters', () => {
        expect(persistedImageSchema.parse({ ...IMAGE, title: 'Gale crater' }).title).toBe('Gale crater');
        const longest = 'a'.repeat(MAX_IMAGE_TITLE_LENGTH);
        expect(persistedImageSchema.parse({ ...IMAGE, title: longest }).title).toBe(longest);
    });

    it('FR-026: an empty or over-long title makes the image unreadable', () => {
        expect(persistedImageSchema.safeParse({ ...IMAGE, title: '' }).success).toBe(false);
        expect(
            persistedImageSchema.safeParse({ ...IMAGE, title: 'a'.repeat(MAX_IMAGE_TITLE_LENGTH + 1) }).success,
        ).toBe(false);
    });

    it('FR-026: a polygon has 3–50 vertices', () => {
        expect(persistedPolygonSchema.safeParse(polygon({ vertices: vertices(MIN_POLYGON_VERTICES) })).success).toBe(
            true,
        );
        expect(persistedPolygonSchema.safeParse(polygon({ vertices: vertices(MAX_POLYGON_VERTICES) })).success).toBe(
            true,
        );
        expect(
            persistedPolygonSchema.safeParse(polygon({ vertices: vertices(MIN_POLYGON_VERTICES - 1) })).success,
        ).toBe(false);
        expect(
            persistedPolygonSchema.safeParse(polygon({ vertices: vertices(MAX_POLYGON_VERTICES + 1) })).success,
        ).toBe(false);
    });

    it('FR-026: an object-prototype name is never an id', () => {
        expect(persistedImageSchema.safeParse({ ...IMAGE, id: '__proto__' }).success).toBe(false);
        expect(persistedPolygonSchema.safeParse(polygon({ imageId: 'constructor' })).success).toBe(false);
    });
});
