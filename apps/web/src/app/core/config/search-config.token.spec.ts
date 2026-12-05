import { TestBed } from '@angular/core/testing';

import { DEFAULT_SEARCH_CONFIG, SEARCH_CONFIG } from './search-config.token';

describe('SEARCH_CONFIG', () => {
    it('provides the defaults at the root without any provider', () => {
        expect(TestBed.inject(SEARCH_CONFIG)).toBe(DEFAULT_SEARCH_CONFIG);
    });

    it('FR-003, SC-002: the typing pause is 300 ms — above the 200 ms between keystrokes at 5 characters per second', () => {
        expect(DEFAULT_SEARCH_CONFIG.pauseMs).toBe(300);
        expect(DEFAULT_SEARCH_CONFIG.pauseMs).toBeGreaterThan(200);
    });

    it("FR-009: the next batch is asked for 40 rows before the end (owner's performance choice, 2026-12-04)", () => {
        expect(DEFAULT_SEARCH_CONFIG.prefetchRows).toBe(40);
    });

    it('SC-005: the prefetch distance stays under one batch, so a prefetched batch never triggers another at once', () => {
        expect(DEFAULT_SEARCH_CONFIG.prefetchRows).toBeLessThan(DEFAULT_SEARCH_CONFIG.batchSize);
    });
});
