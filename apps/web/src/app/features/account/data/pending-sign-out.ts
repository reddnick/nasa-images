import { inject, Injectable } from '@angular/core';

import { BrowserStorage } from '../../../core/storage/browser-storage';

/** Device key of a server sign-out still owed (docs/specs/platform/pwa/plan.md «Device keys»). */
export const PENDING_SIGN_OUT_KEY = 'nasa-search.account.pending-sign-out.v1';

/**
 * PWA FR-024: a sign-out made while offline is completed on the device at once; ending the session on
 * the server waits for the next connection. This remembers that it is owed — across restarts — until
 * the server has ended it. Any value under the key counts as owed: a session is never left alive by a
 * mark that cannot be read.
 */
@Injectable({ providedIn: 'root' })
export class PendingSignOut {
    private readonly storage = inject(BrowserStorage);

    /**
     * `false` when the browser refused to store it: the debt is then held for this session only, and the
     * caller must say so — a restart would forget it.
     */
    mark(at: number = Date.now()): boolean {
        return this.storage.set(PENDING_SIGN_OUT_KEY, JSON.stringify({ at }));
    }

    isOwed(): boolean {
        return this.storage.get(PENDING_SIGN_OUT_KEY) !== null;
    }

    settle(): void {
        this.storage.remove(PENDING_SIGN_OUT_KEY);
    }
}
