import { TestBed } from '@angular/core/testing';

import { DEFAULT_OFFLINE_CONFIG, OFFLINE_CONFIG } from './offline-config.token';

describe('OFFLINE_CONFIG', () => {
    it('provides the defaults at the root without any provider', () => {
        expect(TestBed.inject(OFFLINE_CONFIG)).toBe(DEFAULT_OFFLINE_CONFIG);
    });

    it('FR-026: saved content stays under 50 MB in total', () => {
        expect(DEFAULT_OFFLINE_CONFIG.limitBytes).toBe(50 * 1024 * 1024);
    });

    it('FR-008: saved results are kept for the 20 most recently used phrases, for 7 days at most', () => {
        expect(DEFAULT_OFFLINE_CONFIG.resultsKept).toBe(20);
        expect(DEFAULT_OFFLINE_CONFIG.resultsMaxAgeMs).toBe(7 * 24 * 60 * 60 * 1000);
    });

    it('FR-011: images are downloaded for saving through the same-origin proxy of the API', () => {
        expect(DEFAULT_OFFLINE_CONFIG.imageProxyBase).toBe('/api/v1/image-assets');
    });

    it('FR-027: saved content never waits more than 3 s for IndexedDB to open', () => {
        expect(DEFAULT_OFFLINE_CONFIG.openTimeoutMs).toBe(3000);
    });

    it("FR-027: one image download never takes longer than 20 s, past the proxy's own 15 s upstream timeout", () => {
        expect(DEFAULT_OFFLINE_CONFIG.downloadTimeoutMs).toBe(20_000);
    });
});
