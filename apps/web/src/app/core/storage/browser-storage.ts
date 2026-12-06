import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { filter, fromEvent, map, NEVER, Observable } from 'rxjs';

import { AppLogger } from '../logging/app-logger';

/** What another tab did to a key: wrote it, or removed it (alone, or with a clear of the whole storage). */
export type StorageChange = 'written' | 'removed';

/**
 * `localStorage` behind one small door (query history FR-021/FR-022, the
 * polygon editor FR-016/FR-017). Every call is guarded: a private window,
 * a disabled storage or a full quota degrade to an in-memory map for the
 * session, so the features keep working and nothing throws. Each kind of
 * failure is logged once per session — degraded mode is never silent.
 * No globals — the window comes from `DOCUMENT`.
 */
@Injectable({ providedIn: 'root' })
export class BrowserStorage {
    private readonly logger = inject(AppLogger);
    private readonly warned = new Set<string>();
    private readonly view = inject(DOCUMENT).defaultView;
    private readonly storage = this.resolve(inject(DOCUMENT));
    /**
     * What the storage refused or could not hold — valid for this session only. `null`: removed
     * in this tab after the freeze, while the profile still holds it.
     */
    private readonly memory = new Map<string, string | null>();
    /**
     * PWA FR-016 (QA 2026-12-06 BUG 2, owner: "Compare-and-set"): what this tab last knew of each key in the
     * profile — read before the freeze, or written by itself. `null`: known to be absent.
     */
    private readonly known = new Map<string, string | null>();
    private frozen = false;

    /** `true` when writes reach the browser profile; `false` means in-memory only. */
    get isAvailable(): boolean {
        return this.storage !== null;
    }

    get(key: string): string | null {
        const fromMemory = this.memory.get(key);
        if (fromMemory !== undefined) return fromMemory;
        try {
            const value = this.storage?.getItem(key) ?? null;
            // After the freeze a read is no permission: what another tab wrote meanwhile stays theirs.
            if (!this.frozen) this.known.set(key, value);
            return value;
        } catch (error: unknown) {
            this.warnOnce('Browser storage refused a read; treating the key as absent', { key, error });
            return null;
        }
    }

    /** Returns `false` when the value lives only in memory. */
    set(key: string, value: string): boolean {
        if (this.frozen && !this.isUnchanged(key)) {
            this.memory.set(key, value);
            return false;
        }
        try {
            if (this.storage) {
                this.storage.setItem(key, value);
                this.memory.delete(key);
                this.known.set(key, value);
                return true;
            }
        } catch (error: unknown) {
            this.warnOnce('Browser storage refused a write; keeping it in memory for this session', { key, error });
        }
        this.memory.set(key, value);
        return false;
    }

    /**
     * Sync FR-005, FR-017: a write that must land whole or not at all — the profile holds `value`
     * afterwards, or nothing changed, not even in memory (`false`; the refusal is reported once, like
     * `set`'s). Without any storage the whole app lives in memory, and so does this value (`true`).
     * After `freeze` it lands only on a key no other tab wrote since this one last knew it (`set`'s rule);
     * otherwise nothing changes (`false`).
     */
    trySet(key: string, value: string): boolean {
        if (this.frozen && !this.isUnchanged(key)) return false;
        if (!this.storage) {
            this.memory.set(key, value);
            return true;
        }
        try {
            this.storage.setItem(key, value);
            this.memory.delete(key);
            this.known.set(key, value);
            return true;
        } catch (error: unknown) {
            this.warnOnce('Browser storage refused a write; nothing was changed', { key, error });
            return false;
        }
    }

    /** After `freeze`, a key another tab wrote since this one last knew it is hidden in this tab only. */
    remove(key: string): void {
        if (this.frozen && !this.isUnchanged(key)) {
            this.memory.set(key, null);
            return;
        }
        this.memory.delete(key);
        this.known.set(key, null);
        try {
            this.storage?.removeItem(key);
        } catch (error: unknown) {
            this.warnOnce('Browser storage refused a removal; the value is gone from memory only', { key, error });
        }
    }

    /**
     * Every key that starts with `prefix`, saved or held in memory, once each and sorted — how
     * sync finds its outbox, one key per queued change (sync FR-015, FR-019). A storage that
     * refuses to list reads as holding none.
     */
    keys(prefix: string): string[] {
        const found = new Set<string>();
        try {
            const storage = this.storage;
            for (let index = 0; storage && index < storage.length; index++) {
                const key = storage.key(index);
                if (key?.startsWith(prefix)) found.add(key);
            }
        } catch (error: unknown) {
            this.warnOnce('Browser storage refused to list its keys; treating them as absent', { prefix, error });
        }
        for (const [key, value] of this.memory) {
            if (!key.startsWith(prefix)) continue;
            if (value === null) found.delete(key);
            else found.add(key);
        }
        return [...found].sort();
    }

    /**
     * PWA FR-016: a newer build runs in another tab, and this tab must not overwrite what it
     * stores. From now until the tab reloads, a write lands only by compare-and-set (QA 2026-12-06
     * BUG 2, owner: "Compare-and-set"): on a key whose profile value is still what this tab last
     * knew — read before the freeze, or written by itself — so the newer build has not written it
     * since. Any other `set` and `remove` act in memory only (`set` answers `false`), `trySet`
     * changes nothing (`false`, its whole-or-nothing promise), and reads still see what other tabs
     * write. A key nobody holds counts as known absent. Called only by the platform effect that
     * hears of the newer build.
     */
    freeze(): void {
        if (this.frozen) return;
        this.frozen = true;
        this.logger.warn(
            'A newer build runs in another tab; this tab writes only keys it has not changed since, until it reloads',
        );
    }

    /**
     * FR-025 (query history, added 2026-12-03): another tab or window of the same profile changed
     * `key`, or cleared the whole storage. The browser sends `storage` only to the *other* documents,
     * so a tab never hears its own writes. No window: there are no other tabs. Each change says
     * whether the key was written or removed (a clear removes it too): a removal may not wait where
     * a write does (sync QA 2026-12-05 BUG 2).
     */
    changes(key: string): Observable<StorageChange> {
        if (!this.view) return NEVER;
        return fromEvent<StorageEvent>(this.view, 'storage').pipe(
            filter(event => event.storageArea === this.storage && (event.key === key || event.key === null)),
            map((event): StorageChange => (event.key === null || event.newValue === null ? 'removed' : 'written')),
        );
    }

    /**
     * Sync FR-019: another tab of the same profile changed a key under `prefix` (a queued change
     * added or answered), or cleared the whole storage. Like `changes`, never this tab's own writes.
     */
    changesUnder(prefix: string): Observable<void> {
        if (!this.view) return NEVER;
        return fromEvent<StorageEvent>(this.view, 'storage').pipe(
            filter(event => event.storageArea === this.storage && (event.key === null || event.key.startsWith(prefix))),
            map((): void => undefined),
        );
    }

    /**
     * The compare of compare-and-set: the profile still holds what this tab last knew of `key`. A storage
     * that refuses the read answers "changed" — nothing is overwritten on a guess.
     */
    private isUnchanged(key: string): boolean {
        if (!this.storage) return true;
        try {
            return this.storage.getItem(key) === (this.known.get(key) ?? null);
        } catch (error: unknown) {
            this.warnOnce('Browser storage refused a read; treating the key as absent', { key, error });
            return false;
        }
    }

    private resolve(document: Document): Storage | null {
        try {
            return document.defaultView?.localStorage ?? null;
        } catch (error: unknown) {
            this.warnOnce('Browser storage cannot be reached; working in memory for this session', { error });
            return null;
        }
    }

    /** One line per kind of failure per session: the first of each explains every later one like it. */
    private warnOnce(message: string, context: Readonly<Record<string, unknown>>): void {
        if (this.warned.has(message)) return;
        this.warned.add(message);
        this.logger.warn(message, context);
    }
}
