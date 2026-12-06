import { isRecord } from '../validation/checked';

/** What a saved item is (FR-028 orders the eviction by it). */
export type OfflineKind = 'results' | 'thumbnail' | 'image';

interface OfflineEntryBase {
    /** `results:<normalised phrase>` · `thumbnail:<asset url>` · `image:<result id>` (`offlineKey`). */
    readonly key: string;
    /** FR-026: `Blob.size`, or the UTF-8 length of the results JSON. */
    readonly bytes: number;
    /** Epoch ms. Results: the batch's fetch time (FR-007, FR-008). */
    readonly savedAt: number;
    /** Epoch ms of the last save or read: the least recently used goes first (FR-026, FR-028). */
    readonly lastUsedAt: number;
}

/** The first batch of a phrase; its rows' thumbnail URLs keep those thumbnails alive (FR-011). */
export interface ResultsEntry extends OfflineEntryBase {
    readonly kind: 'results';
    readonly thumbnails: readonly string[];
}

export interface ThumbnailEntry extends OfflineEntryBase {
    readonly kind: 'thumbnail';
    /** The asset URL it came from. */
    readonly url: string;
}

export interface ImageEntry extends OfflineEntryBase {
    readonly kind: 'image';
    /** The asset URL it came from. */
    readonly url: string;
    /** FR-028: its Annotated Image has polygons, so it is removed last. */
    readonly hasPolygons: boolean;
}

/** The metadata row of one saved item (`entries` store, docs/specs/platform/pwa/plan.md «Data model»). */
export type OfflineEntry = ResultsEntry | ThumbnailEntry | ImageEntry;

/** A saved item with its body: results are a JSON string, images and thumbnails a Blob. */
export type OfflineRecord =
    | { readonly entry: ResultsEntry; readonly payload: string }
    | { readonly entry: ThumbnailEntry | ImageEntry; readonly payload: Blob };

/**
 * What became of a save (FR-026, FR-027): kept, refused because it alone is larger than the
 * whole limit, or not kept because IndexedDB is unavailable or refused it.
 */
export type OfflinePutResult = 'saved' | 'too-large' | 'unavailable';

/** What a caller saves; the store adds `bytes` and `lastUsedAt`. */
export type NewOfflineEntry<E extends OfflineEntry = OfflineEntry> = E extends OfflineEntry
    ? Omit<E, 'bytes' | 'lastUsedAt'>
    : never;

/** The one place that spells the keys. */
export const offlineKey = {
    results: (normalisedPhrase: string): string => `results:${normalisedPhrase}`,
    thumbnail: (assetUrl: string): string => `thumbnail:${assetUrl}`,
    image: (resultId: string): string => `image:${resultId}`,
};

/** A row read back from IndexedDB, checked: anything else (another build's shape) is removed, never used. */
export function isOfflineEntry(value: unknown): value is OfflineEntry {
    if (!isRecord(value)) return false;
    const { key, bytes, savedAt, lastUsedAt } = value;
    if (typeof key !== 'string' || !isCount(bytes) || !isCount(savedAt) || !isCount(lastUsedAt)) return false;
    switch (value['kind']) {
        case 'results':
            return Array.isArray(value['thumbnails']) && value['thumbnails'].every(url => typeof url === 'string');
        case 'thumbnail':
            return typeof value['url'] === 'string';
        case 'image':
            return typeof value['url'] === 'string' && typeof value['hasPolygons'] === 'boolean';
        default:
            return false;
    }
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
