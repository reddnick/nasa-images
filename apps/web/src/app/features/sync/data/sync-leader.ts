import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { defer, fromEvent, map, NEVER, Observable, of, share, shareReplay } from 'rxjs';

import { SYNC_CONFIG } from '../../../core/config/sync-config.token';
import { AppLogger } from '../../../core/logging/app-logger';

/** What a following tab posts on the leader's channel: "sync now". */
const SYNC_NOW = 'sync';

/**
 * FR-019 (plan «Effects»): one tab of the profile pushes and pulls — the one
 * holding the Web Lock `leaderLock`, which it keeps while it lives; when it
 * closes, the browser hands the lock to a waiting tab. Without Web Locks, or
 * when the browser refuses the lock, every tab leads: a change sent twice is
 * answered from the account's receipts, never applied twice (ADR-0009).
 *
 * FR-009 (QA 2026-12-04): a following tab that opens or comes back asks the
 * leader to sync, on a `BroadcastChannel` of the same name; what the leader
 * pulls reaches the follower through the shared storage. A browser with Web
 * Locks but no `BroadcastChannel` could not ask, so there every tab leads.
 */
@Injectable({ providedIn: 'root' })
export class SyncLeader {
    private readonly config = inject(SYNC_CONFIG);
    private readonly logger = inject(AppLogger);
    private readonly view = inject(DOCUMENT).defaultView;
    private readonly locks: LockManager | undefined = this.view?.navigator.locks;
    private readonly Channel: typeof BroadcastChannel | undefined = this.view?.BroadcastChannel;
    private channel: BroadcastChannel | null = null;
    private release: (() => void) | null = null;

    /**
     * Whether this tab leads: `false` while it waits for the lock, `true` once
     * it holds it, for the rest of its life. The lock is asked for on the
     * first subscription, once, and let go when the app is destroyed.
     */
    readonly isLeader$: Observable<boolean> = defer(() => this.elect()).pipe(
        shareReplay({ bufferSize: 1, refCount: false }),
    );

    /** Another tab asked the leader to sync now (FR-009); every tab hears it, only a leader acts on it. */
    readonly asked$: Observable<void> = defer(() => {
        const channel = this.open();
        return channel ? fromEvent(channel, 'message') : NEVER;
    }).pipe(
        map((): void => undefined),
        share(),
    );

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            this.release?.();
            this.channel?.close();
        });
    }

    /** A following tab opened or came back: the leader pushes what waits and pulls (FR-009, FR-019). */
    askToSync(): void {
        this.open()?.postMessage(SYNC_NOW);
    }

    private open(): BroadcastChannel | null {
        if (!this.channel && this.Channel) this.channel = new this.Channel(this.config.leaderLock);
        return this.channel;
    }

    private elect(): Observable<boolean> {
        const locks = this.locks;
        if (!locks || !this.Channel) return of(true);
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
