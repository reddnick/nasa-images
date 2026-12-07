import { inject, Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

import { OFFLINE_CONFIG } from '../config/offline-config.token';
import { AppLogger } from '../logging/app-logger';

import { idbRequest, OfflineDb } from './offline-db';
import {
    ImageEntry,
    isOfflineEntry,
    NewOfflineEntry,
    OfflineEntry,
    OfflinePutResult,
    offlineKey,
    OfflineRecord,
    ResultsEntry,
    ThumbnailEntry,
} from './offline.models';

const BOTH_STORES = ['entries', 'payloads'] as const;

/**
 * Saved content — first batches of results, thumbnails, viewer images — under one byte budget
 * (FR-026–FR-028; docs/specs/platform/pwa/plan.md «Data model › Offline Store»). Each call is one
 * IndexedDB transaction over metadata and bodies, so concurrent tabs cannot overshoot the limit
 * or leave a body without its entry.
 *
 * A save that would pass the limit first removes the least recently used content, images with
 * polygons last; a removed batch takes the thumbnails no other batch lists (FR-011). No method
 * throws: a refusal answers `false` or `null`, and the app goes on without the content (FR-027).
 * `removed` tells this tab which bodies went (replaced ones too), so object URLs made from them
 * can be revoked.
 */
@Injectable({ providedIn: 'root' })
export class OfflineStore {
    private readonly db = inject(OfflineDb);
    private readonly config = inject(OFFLINE_CONFIG);
    private readonly logger = inject(AppLogger);
    private isTooLargeReported = false;
    private readonly removedKeys = new Subject<readonly string[]>();

    /**
     * Keys whose stored body this tab removed — evicted, pruned, unreadable, cleared, or replaced
     * by a new save under the same key — once each transaction commits.
     */
    readonly removed: Observable<readonly string[]> = this.removedKeys.asObservable();

    /**
     * FR-026, FR-028: saves the item, making room by the eviction order. `too-large`: it alone
     * passes the limit (logged once); `unavailable`: IndexedDB refused (logged by `OfflineDb`).
     */
    put(entry: NewOfflineEntry<ResultsEntry>, payload: string): Promise<OfflinePutResult>;
    put(entry: NewOfflineEntry<ThumbnailEntry | ImageEntry>, payload: Blob): Promise<OfflinePutResult>;
    async put(entry: NewOfflineEntry, payload: string | Blob): Promise<OfflinePutResult> {
        const bytes = typeof payload === 'string' ? new TextEncoder().encode(payload).length : payload.size;
        if (bytes > this.config.limitBytes) {
            this.reportTooLarge(entry.key, bytes);
            return 'too-large';
        }
        const incoming: OfflineEntry = { ...entry, bytes, lastUsedAt: Date.now() };

        const gone = await this.db.transact(
            BOTH_STORES,
            'readwrite',
            async tx => {
                const { valid, invalid } = await readEntries(tx);
                const others = valid.filter(saved => saved.key !== incoming.key);
                const evicted = evictionFor(others, incoming, this.config.limitBytes);
                const kept = others.filter(saved => !evicted.includes(saved.key));
                const orphans = orphanThumbnails([...kept, incoming]).filter(key => key !== incoming.key);
                const keys = [...invalid, ...evicted, ...orphans];
                await deleteAll(tx, keys);
                await idbRequest(tx.objectStore('entries').put(incoming));
                await idbRequest(tx.objectStore('payloads').put(payload, incoming.key));
                // A replaced body is gone too: an object URL made from it must not outlive it.
                const isReplaced = valid.length > others.length;
                return isReplaced ? [...keys, incoming.key] : keys;
            },
            null,
        );
        if (gone === null) return 'unavailable';
        this.announce(gone);
        return 'saved';
    }

    /**
     * The item under `key` with its body, marked as used now (FR-026); `null` when nothing usable
     * is saved. An entry of another shape, or with a missing or mismatched body, is removed (FR-017).
     */
    async read(key: string): Promise<OfflineRecord | null> {
        const outcome = await this.db.transact(
            BOTH_STORES,
            'readwrite',
            async (tx): Promise<{ record: OfflineRecord | null; gone: readonly string[] }> => {
                const entry: unknown = await idbRequest(tx.objectStore('entries').get(key));
                const payload: unknown = await idbRequest(tx.objectStore('payloads').get(key));
                if (entry === undefined && payload === undefined) return { record: null, gone: [] };

                const record = isOfflineEntry(entry) ? toRecord({ ...entry, lastUsedAt: Date.now() }, payload) : null;
                if (record) {
                    await idbRequest(tx.objectStore('entries').put(record.entry));
                    return { record, gone: [] };
                }
                const { valid } = await readEntries(tx);
                const gone = [key, ...orphanThumbnails(valid.filter(saved => saved.key !== key))];
                await deleteAll(tx, gone);
                return { record: null, gone };
            },
            { record: null, gone: [] },
        );
        this.announce(outcome.gone);
        return outcome.record;
    }

    /** Removes the given keys, and the thumbnails no remaining batch lists (FR-011). */
    remove(keys: readonly string[]): Promise<boolean> {
        const doomed = new Set(keys);
        return this.prune(saved => doomed.has(saved.key));
    }

    /**
     * FR-008: keeps the batches of `phrases` (normalised, the history's most recently used) that
     * are at most `resultsMaxAgeMs` old; every other batch goes, with its orphaned thumbnails.
     */
    keepResults(phrases: readonly string[]): Promise<boolean> {
        const kept = new Set(phrases.map(offlineKey.results));
        const oldest = Date.now() - this.config.resultsMaxAgeMs;
        return this.prune(saved => saved.kind === 'results' && (!kept.has(saved.key) || saved.savedAt < oldest));
    }

    /** FR-028: `resultIds` are every result whose Annotated Image has polygons now; their images go last. */
    async setPolygons(resultIds: readonly string[]): Promise<boolean> {
        const annotated = new Set(resultIds.map(offlineKey.image));
        return this.db.transact(
            ['entries'],
            'readwrite',
            async tx => {
                const { valid } = await readEntries(tx);
                for (const saved of valid) {
                    if (saved.kind !== 'image' || saved.hasPolygons === annotated.has(saved.key)) continue;
                    await idbRequest(tx.objectStore('entries').put({ ...saved, hasPolygons: !saved.hasPolygons }));
                }
                return true;
            },
            false,
        );
    }

    /**
     * Annotated-images FR-019: the result ids whose larger image is saved — what opens offline. Nothing
     * readable (no IndexedDB, a refusal) is nothing saved.
     */
    async savedImageIds(): Promise<readonly string[]> {
        const prefix = offlineKey.image('');
        return this.db.transact(
            ['entries'],
            'readonly',
            async tx => {
                const { valid } = await readEntries(tx);
                return valid.filter(saved => saved.kind === 'image').map(saved => saved.key.slice(prefix.length));
            },
            [],
        );
    }

    /**
     * Annotated-images FR-007, FR-019 (QA 2026-12-07 BUG 1): the saved thumbnails by the image they show —
     * `image/<id>/<file>` in their asset URL — so the images panel shows them offline as the rows do.
     */
    async savedThumbnailUrls(): Promise<Readonly<Record<string, string>>> {
        return this.db.transact(
            ['entries'],
            'readonly',
            async tx => {
                const { valid } = await readEntries(tx);
                const byImage: Record<string, string> = {};
                for (const saved of valid) {
                    if (saved.kind !== 'thumbnail') continue;
                    const id = imageIdOf(saved.url);
                    if (id !== null && !(id in byImage)) byImage[id] = saved.url;
                }
                return byImage;
            },
            {},
        );
    }

    /** FR-025: removes every saved result and image. */
    async clear(): Promise<boolean> {
        const gone = await this.db.transact(
            BOTH_STORES,
            'readwrite',
            async tx => {
                const keys = await idbRequest(tx.objectStore('entries').getAllKeys());
                await idbRequest(tx.objectStore('entries').clear());
                await idbRequest(tx.objectStore('payloads').clear());
                return keys.filter((key): key is string => typeof key === 'string');
            },
            null,
        );
        if (gone === null) return false;
        this.announce(gone);
        return true;
    }

    /** Removes the entries `isDoomed` picks, rows of another shape, and the thumbnails left unlisted. */
    private async prune(isDoomed: (saved: OfflineEntry) => boolean): Promise<boolean> {
        const gone = await this.db.transact(
            BOTH_STORES,
            'readwrite',
            async tx => {
                const { valid, invalid } = await readEntries(tx);
                const doomed = valid.filter(isDoomed).map(saved => saved.key);
                const kept = valid.filter(saved => !doomed.includes(saved.key));
                const keys = [...invalid, ...doomed, ...orphanThumbnails(kept)];
                await deleteAll(tx, keys);
                return keys;
            },
            null,
        );
        if (gone === null) return false;
        this.announce(gone);
        return true;
    }

    /** One line per session: an item that can never fit is a sign the limit or the content changed. */
    private reportTooLarge(key: string, bytes: number): void {
        if (this.isTooLargeReported) return;
        this.isTooLargeReported = true;
        this.logger.warn('Saved content: an item larger than the whole limit was not saved', {
            key,
            bytes,
            limitBytes: this.config.limitBytes,
        });
    }

    private announce(keys: readonly string[]): void {
        if (keys.length > 0) this.removedKeys.next(keys);
    }
}

/** Every metadata row; the ones of another shape are only good for removal (FR-017). */
async function readEntries(tx: IDBTransaction): Promise<{ valid: OfflineEntry[]; invalid: string[] }> {
    const store = tx.objectStore('entries');
    const keys = await idbRequest(store.getAllKeys());
    const rows: unknown[] = await idbRequest(store.getAll());
    const valid: OfflineEntry[] = [];
    const invalid: string[] = [];
    rows.forEach((row, index) => {
        const key = keys[index];
        if (isOfflineEntry(row)) valid.push(row);
        else if (typeof key === 'string') invalid.push(key);
    });
    return { valid, invalid };
}

async function deleteAll(tx: IDBTransaction, keys: readonly string[]): Promise<void> {
    for (const key of keys) {
        await idbRequest(tx.objectStore('entries').delete(key));
        await idbRequest(tx.objectStore('payloads').delete(key));
    }
}

/**
 * FR-026, FR-028: the keys to remove so that `incoming` fits — results, thumbnails and images
 * without polygons by least recent use, then images with polygons by least recent use.
 */
function evictionFor(saved: readonly OfflineEntry[], incoming: OfflineEntry, limitBytes: number): string[] {
    const byLastUse = (a: OfflineEntry, b: OfflineEntry): number => a.lastUsedAt - b.lastUsedAt;
    const isProtected = (entry: OfflineEntry): boolean => entry.kind === 'image' && entry.hasPolygons;
    const order = [
        ...saved.filter(entry => !isProtected(entry)).sort(byLastUse),
        ...saved.filter(isProtected).sort(byLastUse),
    ];
    let total = saved.reduce((sum, entry) => sum + entry.bytes, 0);
    const evicted: string[] = [];
    for (const entry of order) {
        if (total + incoming.bytes <= limitBytes) break;
        evicted.push(entry.key);
        total -= entry.bytes;
    }
    return evicted;
}

/** FR-011, FR-028: the thumbnails no batch among `entries` lists any more. */
function orphanThumbnails(entries: readonly OfflineEntry[]): string[] {
    const listed = new Set(entries.flatMap(entry => (entry.kind === 'results' ? entry.thumbnails : [])));
    return entries.filter(entry => entry.kind === 'thumbnail' && !listed.has(entry.url)).map(entry => entry.key);
}

/** Pairs an entry with its body: results with a string, images and thumbnails with a Blob. */
function toRecord(entry: OfflineEntry, payload: unknown): OfflineRecord | null {
    if (entry.kind === 'results') return typeof payload === 'string' ? { entry, payload } : null;
    return payload instanceof Blob ? { entry, payload } : null;
}

/** `https://images-assets.nasa.gov/image/<id>/<file>` → `<id>`; anything else: `null`. */
function imageIdOf(assetUrl: string): string | null {
    let url: URL;
    try {
        url = new URL(assetUrl);
    } catch {
        return null;
    }
    const [root, kind, id, file, ...rest] = url.pathname.split('/');
    return root === '' && kind === 'image' && id && file && rest.length === 0 ? decodeURIComponent(id) : null;
}
