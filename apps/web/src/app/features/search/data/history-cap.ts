import { RememberedQuery } from './history.models';

/**
 * FR-004 as one rule for every door into the store: the entries that
 * survive the cap, least recently *used* dropped first, the rest in their
 * original order. Used by the reducer at hydration and by the storage on
 * load (a tampered or oversized profile, FR-022).
 */
export function keepMostRecentlyUsed(entries: readonly RememberedQuery[], maxEntries: number): RememberedQuery[] {
    if (entries.length <= maxEntries) return [...entries];
    const dropped = new Set(
        [...entries].sort((a, b) => a.lastUsedAt - b.lastUsedAt).slice(0, entries.length - maxEntries),
    );
    return entries.filter(entry => !dropped.has(entry));
}
