import { DEFAULT_SYNC_CONFIG } from '../../../core/config/sync-config.token';

import { backoff, SyncAttempts } from './backoff';

describe('backoff', () => {
    it('FR-016: the first retry waits 5 s and each next wait doubles', () => {
        expect([1, 2, 3, 4, 5, 6].map(attempt => backoff(attempt, DEFAULT_SYNC_CONFIG))).toEqual([
            5_000, 10_000, 20_000, 40_000, 80_000, 160_000,
        ]);
    });

    it('FR-016: retries are never more than 5 min apart, however long the account is away', () => {
        expect(backoff(7, DEFAULT_SYNC_CONFIG)).toBe(300_000);
        expect(backoff(50, DEFAULT_SYNC_CONFIG)).toBe(300_000);
        expect(backoff(5_000, DEFAULT_SYNC_CONFIG)).toBe(300_000);
    });

    it('an attempt below the first counts as the first', () => {
        expect(backoff(0, DEFAULT_SYNC_CONFIG)).toBe(5_000);
        expect(backoff(-3, DEFAULT_SYNC_CONFIG)).toBe(5_000);
    });

    it('follows the configured timings', () => {
        expect(backoff(3, { retryBaseMs: 100, retryMaxMs: 250 })).toBe(250);
        expect(backoff(2, { retryBaseMs: 100, retryMaxMs: 250 })).toBe(200);
    });
});

describe('SyncAttempts', () => {
    it('FR-016: counts failures in a row and starts over after a success', () => {
        const attempts = new SyncAttempts();
        expect([attempts.failed(), attempts.failed()]).toEqual([1, 2]);
        attempts.succeeded();
        expect(attempts.failed()).toBe(1);
    });
});
