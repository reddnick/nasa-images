import type { ImageRecord, PhraseRecord, PolygonRecord } from '@nasa-search/contracts';

/** A range removal: "history cleared" or "every polygon of an image removed" (ADR-0009). */
export interface Marker {
    /** Effective time of the latest clear. */
    readonly at: number;
    /** Its place in the account's change order, for the `baseCursor` floor. */
    readonly seq: number;
}

/** Where a new version lands: its place in the order, its effective time and the change that made it. */
export interface NewVersion {
    readonly seq: number;
    readonly effectiveAt: number;
    readonly changeId: string;
}

/** The current version of one item as the account holds it. */
export interface StoredVersion {
    readonly key: string;
    readonly seq: number;
    readonly effectiveAt: number;
    readonly removed: boolean;
}

export interface StoredPhrase extends StoredVersion {
    /** Null for a tombstone. */
    readonly record: PhraseRecord | null;
}

export interface StoredPolygon extends StoredVersion {
    readonly imageId: string;
    /** Null for a tombstone. */
    readonly record: PolygonRecord | null;
}

export interface StoredImage extends StoredVersion {
    /** Null for a placeholder that only holds a marker for an image the account has not seen yet. */
    readonly record: ImageRecord | null;
    readonly livePolygons: number;
    readonly polygonsCleared: Marker | null;
}

/** The item an answer's record is read from. */
export interface ItemRef {
    readonly kind: 'phrase' | 'image' | 'polygon';
    readonly key: string;
}

/** The stored answer to a change id (FR-015, FR-019). */
export interface Receipt {
    readonly changeId: string;
    readonly outcome: 'applied' | 'superseded';
    /** Null for the range clears, which answer without a record. */
    readonly item: ItemRef | null;
    readonly appliedAt: number;
}
