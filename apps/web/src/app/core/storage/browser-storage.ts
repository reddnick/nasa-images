import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

import { AppLogger } from '../logging/app-logger';

/**
 * `localStorage` behind one small door (query history FR-021/FR-022, the
 * polygon editor FR-016/FR-017). Every call is guarded: a private window,
 * a disabled storage or a full quota degrade to an in-memory map for the
 * session, so the features keep working and nothing throws. No globals —
 * the window comes from `DOCUMENT`.
 */
@Injectable({ providedIn: 'root' })
export class BrowserStorage {
    private readonly logger = inject(AppLogger);
    private readonly storage = this.resolve(inject(DOCUMENT));
    /** What the storage refused or could not hold — valid for this session only. */
    private readonly memory = new Map<string, string>();
    private warned = false;

    /** `true` when writes reach the browser profile; `false` means in-memory only. */
    get isAvailable(): boolean {
        return this.storage !== null;
    }

    get(key: string): string | null {
        const fromMemory = this.memory.get(key);
        if (fromMemory !== undefined) return fromMemory;
        try {
            return this.storage?.getItem(key) ?? null;
        } catch {
            return null;
        }
    }

    /** Returns `false` when the value lives only in memory. */
    set(key: string, value: string): boolean {
        try {
            if (this.storage) {
                this.storage.setItem(key, value);
                this.memory.delete(key);
                return true;
            }
        } catch (error: unknown) {
            if (!this.warned) {
                this.warned = true;
                this.logger.warn('Browser storage refused a write; keeping it in memory for this session', {
                    key,
                    error,
                });
            }
        }
        this.memory.set(key, value);
        return false;
    }

    remove(key: string): void {
        this.memory.delete(key);
        try {
            this.storage?.removeItem(key);
        } catch {
            // Nothing to do: the value is gone from memory, and the storage cannot be reached.
        }
    }

    private resolve(document: Document): Storage | null {
        try {
            return document.defaultView?.localStorage ?? null;
        } catch {
            return null;
        }
    }
}
