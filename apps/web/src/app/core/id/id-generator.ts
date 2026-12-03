import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

import { AppLogger } from '../logging/app-logger';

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
    private readonly logger = inject(AppLogger);
    private fallbackCount = 0;
    private warned = false;

    next(): string {
        try {
            if (typeof this.crypto?.randomUUID === 'function') return this.crypto.randomUUID();
        } catch (error: unknown) {
            // The session-local id below is just as good for a local store; a refusal is still worth one line.
            if (!this.warned) {
                this.warned = true;
                this.logger.warn('crypto.randomUUID refused; using session-local ids', { error });
            }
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
