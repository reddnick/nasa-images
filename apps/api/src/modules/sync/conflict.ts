/**
 * Who wins (ADR-0009, FR-011, FR-012): for one item the higher effective
 * time wins whole; on a tie a removal wins, then the later arrival. A
 * change at or before a range marker loses to it. Pure; no I/O.
 */

/** The item's current version as the account holds it. */
export interface Current {
    readonly effectiveAt: number;
    readonly removed: boolean;
}

export type Decision =
    { readonly outcome: 'apply' } | { readonly outcome: 'superseded'; readonly by: 'version' | 'marker' };

const APPLY: Decision = { outcome: 'apply' };
const BY_VERSION: Decision = { outcome: 'superseded', by: 'version' };
const BY_MARKER: Decision = { outcome: 'superseded', by: 'marker' };

/** A version made at `versionAt` is removed by a range clear made at `clearAt` — on a tie too. */
export function isClearedBy(versionAt: number, clearAt: number): boolean {
    return versionAt <= clearAt;
}

/**
 * A put (remember, use, close, move, rotate…) at `effectiveAt`, against the
 * item and its range marker. The item's own version is compared first: a
 * put older than both a later version and a clear loses to the version,
 * which stays — `by: 'marker'` means the item holds nothing newer than the
 * put, so the clear's removal is what the device must be told.
 */
export function decidePut(current: Current | null, markerAt: number | null, effectiveAt: number): Decision {
    if (current !== null && current.effectiveAt > effectiveAt) return BY_VERSION;
    if (current?.effectiveAt === effectiveAt && current.removed) return BY_VERSION;
    if (markerAt !== null && isClearedBy(effectiveAt, markerAt)) return BY_MARKER;
    return APPLY;
}

/**
 * A removal at `effectiveAt`. Range markers do not matter: a removal older
 * than one leaves a tombstone that an older put still loses to, and the
 * marker covers the time between them.
 */
export function decideRemove(current: Current | null, effectiveAt: number): Decision {
    if (current === null) return APPLY;
    return current.effectiveAt > effectiveAt ? BY_VERSION : APPLY;
}

/** A range clear at `effectiveAt` against the range's current marker: it only ever moves forward. */
export function decideClear(markerAt: number | null, effectiveAt: number): Decision {
    return markerAt !== null && isClearedBy(effectiveAt, markerAt) ? BY_MARKER : APPLY;
}
