import { TestBed } from '@angular/core/testing';

import { ANNOTATED_IMAGES_CONFIG, DEFAULT_ANNOTATED_IMAGES_CONFIG } from './annotated-images-config.token';

describe('ANNOTATED_IMAGES_CONFIG', () => {
    it('provides the defaults at the root without any provider', () => {
        expect(TestBed.inject(ANNOTATED_IMAGES_CONFIG)).toBe(DEFAULT_ANNOTATED_IMAGES_CONFIG);
    });

    it('FR-010 (D3): at most 4 library lookups run at once', () => {
        expect(DEFAULT_ANNOTATED_IMAGES_CONFIG.lookupConcurrency).toBe(4);
    });

    it('FR-010: items have a fixed height and a small buffer beyond the visible part', () => {
        expect(DEFAULT_ANNOTATED_IMAGES_CONFIG.itemHeightPx).toBe(72);
        expect(DEFAULT_ANNOTATED_IMAGES_CONFIG.overscanItems).toBe(5);
    });

    it('review MEDIUM 5: a lookup that has not answered in 15 s has failed, and is asked again later', () => {
        expect(DEFAULT_ANNOTATED_IMAGES_CONFIG.lookupTimeoutMs).toBe(15_000);
    });

    it('FR-010, SC-003: the visible items are looked up once the list rests for 150 ms, not mid-scroll', () => {
        expect(DEFAULT_ANNOTATED_IMAGES_CONFIG.lookupPauseMs).toBe(150);
    });
});
