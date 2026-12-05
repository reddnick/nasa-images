import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

/**
 * The device's clock as sync reads it (ADR-0009): `madeAt` of every queued
 * change and `sentAt` of every push. Never the same value twice in a tab and
 * never backwards, so the newer of two changes of one item always sorts
 * after the older (the push sends only the newest).
 */
@Injectable({ providedIn: 'root' })
export class SyncClock {
    private last = 0;

    now(): number {
        this.last = Math.max(Date.now(), this.last + 1);
        return this.last;
    }
}

/** Formats 16 random bytes as an RFC 4122 version-4 UUID. */
function toUuid(bytes: Uint8Array): string {
    const hex = Array.from(bytes, (byte, index) => {
        // Version 4 in the 7th byte, variant 10xx in the 9th.
        const value = index === 6 ? (byte & 0x0f) | 0x40 : index === 8 ? (byte & 0x3f) | 0x80 : byte;
        return value.toString(16).padStart(2, '0');
    }).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Ids of queued changes (FR-015: the account answers a repeated id from its
 * receipts): always a UUID, as the wire format requires — `randomUUID`
 * where the browser has it, else random bytes (an insecure context has
 * `getRandomValues` but no `randomUUID`), else `Math.random`.
 */
@Injectable({ providedIn: 'root' })
export class ChangeIds {
    private readonly crypto: Crypto | null = inject(DOCUMENT).defaultView?.crypto ?? null;

    next(): string {
        const crypto = this.crypto;
        if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
        const bytes = new Uint8Array(16);
        if (typeof crypto?.getRandomValues === 'function') crypto.getRandomValues(bytes);
        else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
        return toUuid(bytes);
    }
}
