import { TestBed } from '@angular/core/testing';

import { DEFAULT_SYNC_CONFIG, SYNC_CONFIG } from './sync-config.token';

describe('SYNC_CONFIG', () => {
    it('provides the defaults at the root without any provider', () => {
        expect(TestBed.inject(SYNC_CONFIG)).toBe(DEFAULT_SYNC_CONFIG);
    });

    it('FR-008: a change waits at most 1 s before it is sent', () => {
        expect(DEFAULT_SYNC_CONFIG.pushDelayMs).toBe(1000);
    });

    it('FR-016: retries start after 5 s and never wait more than 5 min', () => {
        expect(DEFAULT_SYNC_CONFIG.retryBaseMs).toBe(5000);
        expect(DEFAULT_SYNC_CONFIG.retryMaxMs).toBe(300_000);
    });

    it('pushes at most 100 changes and pulls 500 records per request — the wire limits', () => {
        expect(DEFAULT_SYNC_CONFIG.pushBatchSize).toBe(100);
        expect(DEFAULT_SYNC_CONFIG.pullPageSize).toBe(500);
    });

    it('FR-019: keeps its meta under a versioned key and elects one leader tab by a named lock', () => {
        expect(DEFAULT_SYNC_CONFIG.storageKey).toBe('nasa-search.sync.v1');
        expect(DEFAULT_SYNC_CONFIG.leaderLock).toBe('nasa-search.sync.leader');
    });
});
