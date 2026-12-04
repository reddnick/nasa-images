import { InjectionToken } from '@angular/core';
import { PULL_DEFAULT_LIMIT, PUSH_MAX_CHANGES } from '@nasa-search/contracts';

/**
 * Every timing and limit of sync in one place (docs/specs/sync/user-data/plan.md
 * «Configuration token»), so tests can shrink them and the code never
 * hard-codes a number.
 */
export interface SyncConfig {
    /** FR-008: changes made within this window go in one push (sent within 2 s of the change). */
    readonly pushDelayMs: number;
    /** FR-016: the first retry waits this long; each next wait doubles. */
    readonly retryBaseMs: number;
    /** FR-016: retries are never further apart than this. */
    readonly retryMaxMs: number;
    /** One push carries at most this many changes — the server's limit. */
    readonly pushBatchSize: number;
    /** One pull asks for this many records. */
    readonly pullPageSize: number;
    /** The meta key; outbox entries live under `<storageKey>.outbox.<change id>` (FR-015, FR-019). */
    readonly storageKey: string;
    /** FR-019: the Web Lock the leader tab holds while it lives. */
    readonly leaderLock: string;
}

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
    pushDelayMs: 1000,
    retryBaseMs: 5000,
    retryMaxMs: 300_000,
    pushBatchSize: PUSH_MAX_CHANGES,
    pullPageSize: PULL_DEFAULT_LIMIT,
    storageKey: 'nasa-search.sync.v1',
    leaderLock: 'nasa-search.sync.leader',
};

export const SYNC_CONFIG = new InjectionToken<SyncConfig>('SYNC_CONFIG', {
    providedIn: 'root',
    factory: () => DEFAULT_SYNC_CONFIG,
});
