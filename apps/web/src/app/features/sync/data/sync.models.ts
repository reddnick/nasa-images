import type { ImageRecord, PhraseRecord, PolygonRecord, WireChange } from './sync.schemas';

/**
 * The version of the data shapes this app speaks to the account (FR-026):
 * sent with every request, and an answer in a newer version stops sync with
 * a request to reload. The API's `SYNC_DATA_VERSION` must move with it.
 */
export const SYNC_DATA_VERSION = 1;

/** Why sync stopped or waits for a retry, and so what the user is asked to do (FR-020, plan «State»). */
export type SyncFailure =
    /** Act: sign in again (FR-017). */
    | 'session-expired'
    /** Act: reload — the account speaks a newer version, or the server refused this one (FR-026). */
    | 'reload-required'
    /** Act: reload — the account holds data this version cannot read (FR-026, Edge Cases). */
    | 'unreadable'
    /** Act: reload — the server refused a batch (422). */
    | 'rejected'
    /** No action: the account cannot be reached; retrying (FR-016). */
    | 'unavailable';

/**
 * What a failed sync request means — serialisable, it travels in actions
 * (ADR-0002). `offline`: nothing reached a server, wait for the connection;
 * `cursor-ahead`: the account is behind this device's cursor (a restored
 * backup), pull everything again from 0 (FR-009).
 */
export type SyncError =
    | { readonly kind: 'offline' }
    | { readonly kind: 'cursor-ahead' }
    | { readonly kind: 'failed'; readonly reason: SyncFailure };

/** The state the indicator shows (FR-020, plan «State»). */
export type SyncPhase =
    /** Not signed in, or a copy without an account. */
    | { readonly status: 'off' }
    | { readonly status: 'combining' }
    | { readonly status: 'up-to-date' }
    | { readonly status: 'sending' }
    | { readonly status: 'waiting'; readonly reason: 'offline' | 'quota' }
    | { readonly status: 'failed'; readonly reason: SyncFailure; readonly retryAt: number | null };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A change of the device copy before it is queued: the operation and its
 * payload. Queuing adds the change id, `madeAt` and `baseCursor` (ADR-0009).
 */
export type LocalChange = DistributiveOmit<WireChange, 'id' | 'madeAt' | 'baseCursor'>;

/**
 * One queued change, under its own storage key (plan «Device storage»): it
 * belongs to the account it was made under (spec Key Entities), names its
 * item so a newer change of the same item replaces it, and is `held` while
 * the account is over its quota (FR-027).
 */
export interface OutboxEntry {
    readonly accountId: string;
    readonly itemKey: string;
    readonly held: boolean;
    readonly change: WireChange;
}

/** What the outbox of the owner holds: every queued change, and how many of them wait for the quota (FR-022, FR-027). */
export interface OutboxCount {
    readonly pending: number;
    readonly held: number;
}

/** Why the account's copy left this device (plan «Session reconcile»). */
export type DeviceCopyRemovalReason =
    /** FR-021, SC-010: this tab or another signed out. */
    | 'signed-out'
    /** FR-024: the account no longer exists. */
    | 'account-deleted'
    /** FR-018: another account signed in over this one's copy. */
    | 'other-account';

/** An image that lost polygons to the 20-polygon limit, by the name the user knows it by (FR-007). */
export interface TrimmedImage {
    readonly imageId: string;
    /** The account's title, else the device's, else the image id. */
    readonly title: string;
}

/** What one first-sign-in combine did, told in one message (FR-007, SC-002). */
export interface CombineSummary {
    /** Phrases of the device that the account did not have and that were kept. */
    readonly phrasesAdded: number;
    /** Images with a kept device polygon that had none in the account. */
    readonly imagesAdded: number;
    readonly trimmed: readonly TrimmedImage[];
}

/**
 * A combine in progress (FR-005): the combined copy and its changes, written
 * in one `setItem` before anything else, so a reload half-way repeats the
 * copy and never the summing. Times are on the server's clock.
 */
export interface StagedCombine {
    readonly accountId: string;
    /** The cursor of the full pull the combine was made from. */
    readonly cursor: number;
    readonly phrases: readonly PhraseRecord[];
    readonly images: readonly ImageRecord[];
    readonly polygons: readonly PolygonRecord[];
    readonly entries: readonly OutboxEntry[];
    readonly summary: CombineSummary;
}

/** What sync keeps under its meta key (plan «Device storage»). */
export interface SyncMeta {
    readonly version: 1;
    /** The account the device copy belongs to; `null` = a copy without an account (FR-018). */
    readonly owner: string | null;
    /** Records up to this `seq` are applied to the device copy (FR-009). */
    readonly cursor: number;
    readonly phase: 'ready' | 'combining';
    readonly staged?: StagedCombine;
    /** Written by the leader tab, so every tab shows the same state (FR-019, FR-020). */
    readonly status: SyncPhase;
    readonly lastSuccessAt: number | null;
    /** FR-027: the "did not fit" notice is shown once until the quota frees. */
    readonly quotaNoticeShown: boolean;
}

/*
 * What sync reads of the two tier 1 stores (plan «Tracking»). Structural, so
 * the search domain's `RememberedQuery` and the annotations domain's
 * `AnnotatedImage` / `Polygon` fit without sync importing their internals.
 */

/** A remembered phrase; the search domain's `words` is derived and never sent. */
export interface TrackedPhrase {
    readonly phrase: string;
    readonly firstUsedAt: number;
    readonly lastUsedAt: number;
    readonly useCount: number;
    readonly openCount: number;
    readonly lastMatchCount: number;
}

export interface TrackedImage {
    readonly id: string;
    readonly frameWidth: number;
    readonly frameHeight: number;
    readonly title?: string;
}

export interface TrackedPolygon {
    readonly id: string;
    readonly imageId: string;
    readonly vertices: readonly { readonly x: number; readonly y: number }[];
    readonly rotation: number;
    readonly colorIndex: number;
    readonly order: number;
    readonly createdAt: number;
    /** Read as `createdAt` when absent (FR-006, data saved before sync). */
    readonly changedAt?: number;
}

/** Everything sync keeps in step: the persistable state of the two stores. */
export interface TrackedSnapshot {
    readonly phrases: readonly TrackedPhrase[];
    readonly images: readonly TrackedImage[];
    readonly polygons: readonly TrackedPolygon[];
}

/**
 * Why the stores changed, as far as tracking cares: a removal of everything
 * is one change, not one per item; what came from the account or another tab
 * (`hydrated`, `remoteApplied`) only moves the baseline (FR-008).
 */
export type TrackedCause =
    | { readonly kind: 'change' }
    | { readonly kind: 'history-cleared' }
    | { readonly kind: 'image-cleared'; readonly imageId: string }
    | { readonly kind: 'untracked' };
