import { InjectionToken } from '@angular/core';

/**
 * Every numeric limit of the typeahead spec in one place, so tests can
 * shrink them and the rest of the code never hard-codes a number.
 * Values: docs/specs/search/typeahead-results/spec.md, FR-003…FR-017.
 */
export interface SearchConfig {
    /** FR-003: a search starts only after the user stops typing for this long. */
    readonly pauseMs: number;
    /** FR-004: shorter phrases do not search. */
    readonly minLength: number;
    /** FR-004: the field refuses longer phrases. */
    readonly maxLength: number;
    /** FR-008: results per batch (NASA `page_size`). */
    readonly batchSize: number;
    /** FR-009: request the next batch this many rows before the end. */
    readonly prefetchRows: number;
    /** FR-011: the source refuses to page past this many results. */
    readonly browseCap: number;
    /** FR-014: how long a fetched batch is served from memory. */
    readonly cacheTtlMs: number;
    /** FR-014: how many phrases the cache keeps (least recently used dropped first). */
    readonly cacheMaxGroups: number;
    /** FR-017: delays before each automatic retry of a transient failure. */
    readonly retryDelaysMs: readonly number[];
}

export const DEFAULT_SEARCH_CONFIG: SearchConfig = {
    pauseMs: 300,
    minLength: 2,
    maxLength: 100,
    batchSize: 50,
    prefetchRows: 40,
    browseCap: 10_000,
    cacheTtlMs: 5 * 60 * 1000,
    cacheMaxGroups: 50,
    retryDelaysMs: [500, 1500],
};

export const SEARCH_CONFIG = new InjectionToken<SearchConfig>('SEARCH_CONFIG', {
    providedIn: 'root',
    factory: () => DEFAULT_SEARCH_CONFIG,
});
