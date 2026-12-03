import { InjectionToken } from '@angular/core';

/**
 * Every numeric limit of the query-history spec in one place
 * (docs/specs/search/query-history/spec.md, FR-003, FR-004, FR-007, FR-021).
 */
export interface HistoryConfig {
    /** FR-004: at most this many remembered phrases; least recently used dropped first. */
    readonly maxEntries: number;
    /** FR-007, FR-011: suggestions shown at once. */
    readonly maxSuggestions: number;
    /** FR-003: a single-use phrase remembered this recently is replaced by a phrase that extends it. */
    readonly prefixWindowMs: number;
    /** FR-021: writes to storage are coalesced over this window. */
    readonly persistDebounceMs: number;
    /** FR-021: the storage key; the version suffix changes with the persisted shape. */
    readonly storageKey: string;
}

export const DEFAULT_HISTORY_CONFIG: HistoryConfig = {
    maxEntries: 100,
    maxSuggestions: 8,
    prefixWindowMs: 10_000,
    persistDebounceMs: 250,
    storageKey: 'nasa-search.history.v1',
};

export const HISTORY_CONFIG = new InjectionToken<HistoryConfig>('HISTORY_CONFIG', {
    providedIn: 'root',
    factory: () => DEFAULT_HISTORY_CONFIG,
});
