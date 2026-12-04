import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { defer, Observable, of, shareReplay } from 'rxjs';

import { SYNC_CONFIG } from '../../../core/config/sync-config.token';
import { AppLogger } from '../../../core/logging/app-logger';

/**
 * FR-019 (plan «Effects»): one tab of the profile pushes and pulls — the one
 * holding the Web Lock `leaderLock`, which it keeps while it lives; when it
 * closes, the browser hands the lock to a waiting tab. Without Web Locks, or
 * when the browser refuses the lock, every tab leads: a change sent twice is
 * answered from the account's receipts, never applied twice (ADR-0009).
 */
@Injectable({ providedIn: 'root' })
export class SyncLeader {
    private readonly config = inject(SYNC_CONFIG);
    private readonly logger = inject(AppLogger);
    private readonly locks: LockManager | undefined = inject(DOCUMENT).defaultView?.navigator.locks;
    private release: (() => void) | null = null;

    /**
     * Whether this tab leads: `false` while it waits for the lock, `true` once
     * it holds it, for the rest of its life. The lock is asked for on the
     * first subscription, once, and let go when the app is destroyed.
     */
    readonly isLeader$: Observable<boolean> = defer(() => this.elect()).pipe(
        shareReplay({ bufferSize: 1, refCount: false }),
    );

    constructor() {
        inject(DestroyRef).onDestroy(() => this.release?.());
    }

    private elect(): Observable<boolean> {
        const locks = this.locks;
        if (!locks) return of(true);
        return new Observable<boolean>(subscriber => {
            subscriber.next(false);
            const held = new Promise<void>(resolve => (this.release = resolve));
            const leadAlone = (error: unknown): void => {
                this.logger.warn('The sync leader lock was refused; this tab syncs on its own', { error });
                subscriber.next(true);
            };
            // A refusal arrives as a rejection; a broken or polyfilled API may throw at once instead.
            try {
                locks
                    .request(this.config.leaderLock, () => {
                        subscriber.next(true);
                        return held;
                    })
                    .catch(leadAlone);
            } catch (error: unknown) {
                leadAlone(error);
            }
        });
    }
}
