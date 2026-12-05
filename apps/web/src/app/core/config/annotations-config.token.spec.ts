import { TestBed } from '@angular/core/testing';
import { POLYGON_PALETTE_SIZE } from '@nasa-search/contracts';

import { ANNOTATIONS_CONFIG, DEFAULT_ANNOTATIONS_CONFIG } from './annotations-config.token';

describe('ANNOTATIONS_CONFIG', () => {
    it('provides the defaults at the root without any provider', () => {
        expect(TestBed.inject(ANNOTATIONS_CONFIG)).toBe(DEFAULT_ANNOTATIONS_CONFIG);
    });

    it('FR-010: the palette has six distinct colours, amber, green and blue first, each with a translucent fill', () => {
        const { palette } = DEFAULT_ANNOTATIONS_CONFIG;
        expect(palette).toHaveLength(6);
        expect(new Set(palette.map(colour => colour.stroke)).size).toBe(6);
        expect(palette.slice(0, 3).map(colour => colour.stroke)).toEqual(['#FFC107', '#4CAF50', '#2196F3']);
        for (const colour of palette) expect(colour.fill).toMatch(/^rgba\(\d+,\s?\d+,\s?\d+,\s?\.35\)$/);
    });

    it('sync FR-026 (owner 2026-12-04): the palette is the size the account checks a colour index against', () => {
        expect(DEFAULT_ANNOTATIONS_CONFIG.palette).toHaveLength(POLYGON_PALETTE_SIZE);
    });

    it('FR-011: an image holds at most 20 polygons and a polygon at most 50 vertices', () => {
        expect(DEFAULT_ANNOTATIONS_CONFIG.maxPolygonsPerImage).toBe(20);
        expect(DEFAULT_ANNOTATIONS_CONFIG.maxVertices).toBe(50);
    });

    it('FR-007, FR-008, FR-025: the display-pixel tolerances are 8 (close), 4 (minimum distance) and 8 (hit)', () => {
        expect(DEFAULT_ANNOTATIONS_CONFIG.closeTolerancePx).toBe(8);
        expect(DEFAULT_ANNOTATIONS_CONFIG.minVertexDistancePx).toBe(4);
        expect(DEFAULT_ANNOTATIONS_CONFIG.hitTolerancePx).toBe(8);
    });

    it('FR-021, FR-031: rotation snaps to 15°, keys turn by 1° / 15° and move by 1 / 10 image px', () => {
        expect(DEFAULT_ANNOTATIONS_CONFIG.rotationSnapDeg).toBe(15);
        expect(DEFAULT_ANNOTATIONS_CONFIG.rotateStepDeg).toBe(1);
        expect(DEFAULT_ANNOTATIONS_CONFIG.rotateFastDeg).toBe(15);
        expect(DEFAULT_ANNOTATIONS_CONFIG.nudgePx).toBe(1);
        expect(DEFAULT_ANNOTATIONS_CONFIG.nudgeFastPx).toBe(10);
    });

    it('FR-002: an image of unknown proportions is reserved at 4:3', () => {
        expect(DEFAULT_ANNOTATIONS_CONFIG.fallbackAspect).toBeCloseTo(4 / 3, 10);
    });

    it('FR-016: writes are coalesced over 250 ms under a versioned storage key', () => {
        expect(DEFAULT_ANNOTATIONS_CONFIG.persistDebounceMs).toBe(250);
        expect(DEFAULT_ANNOTATIONS_CONFIG.storageKey).toBe('nasa-search.annotations.v1');
    });
});
