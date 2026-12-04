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
 * FR-016: which retry the back-off is at. It moves one step each time the
 * back-off timer fires, and starts over after any success — not once per
 * failed request: a retry runs the push and the pull, and both fail when the
 * account cannot be reached, which counted two steps per retry and made the
 * waits 5, 20, 80 s (QA 2026-12-04). A failure outside the timer (a return
 * to the page, a reconnection) waits as long as the retry it replaces.
 */
@Injectable({ providedIn: 'root' })
export class SyncAttempts {
    private retries = 0;

    /** The retry a failure now schedules: 1 for the first. */
    next(): number {
        return this.retries + 1;
    }

    /** The back-off timer fired: the scheduled retry is being made. */
    retried(): void {
        this.retries += 1;
    }

    succeeded(): void {
        this.retries = 0;
    }
}
