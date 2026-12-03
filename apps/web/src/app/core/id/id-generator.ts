import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

/**
 * Stable identities for what the app stores (polygons, FR-013):
 * `crypto.randomUUID()` of the window behind `DOCUMENT` — no globals. When
 * there is no window, no `crypto`, or the engine refuses (an insecure
 * context has no `randomUUID`), a session-local id steps in so the app
 * keeps working and nothing ever throws.
 */
@Injectable({ providedIn: 'root' })
export class IdGenerator {
    private readonly crypto: Crypto | null = inject(DOCUMENT).defaultView?.crypto ?? null;
    private fallbackCount = 0;

    next(): string {
        try {
            if (typeof this.crypto?.randomUUID === 'function') return this.crypto.randomUUID();
        } catch {
            // The engine refused: the session-local id below is just as good for a local store.
        }
        return this.nextFallbackId();
    }

    /** Unique within the session — a counter guards against two ids in the same millisecond. */
    private nextFallbackId(): string {
        this.fallbackCount += 1;
        const random = Math.random().toString(36).slice(2, 10);
        return `local-${Date.now().toString(36)}-${this.fallbackCount.toString(36)}-${random}`;
    }
}
