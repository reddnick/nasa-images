import { Injectable } from '@angular/core';

import { SyncConfig } from '../../../core/config/sync-config.token';

/**
 * FR-016: how long to wait before the `attempt`-th retry (1 = the first):
 * `retryBaseMs` (5 s), doubled each time, never more than `retryMaxMs`
 * (5 min). No jitter: a handful of devices per account cannot stampede the
 * server, and the spec's timings stay exact.
 */
export function backoff(attempt: number, config: Pick<SyncConfig, 'retryBaseMs' | 'retryMaxMs'>): number {
    const doublings = Math.max(0, Math.floor(attempt) - 1);
    return Math.min(config.retryBaseMs * 2 ** doublings, config.retryMaxMs);
}

/**
 * FR-016: the failed sync requests in a row — the back-off grows with them
 * and starts over after any success. One counter for the push and the pull:
 * both fail for the same reason when the account cannot be reached.
 */
@Injectable({ providedIn: 'root' })
export class SyncAttempts {
    private failures = 0;

    /** One more failure; returns its number, 1 for the first. */
    failed(): number {
        this.failures += 1;
        return this.failures;
    }

    succeeded(): void {
        this.failures = 0;
    }
}
