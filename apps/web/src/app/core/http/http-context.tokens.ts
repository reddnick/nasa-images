import { HttpContextToken } from '@angular/common/http';

/**
 * Opts a GET request into the response cache (FR-014, FR-015). Entries are
 * grouped by `group` — the search phrase — so eviction drops whole phrases,
 * and expire after `ttlMs` (default: `SEARCH_CONFIG.cacheTtlMs`).
 */
export interface CachePolicy {
    readonly group: string;
    readonly ttlMs?: number;
}

export const CACHE_POLICY = new HttpContextToken<CachePolicy | null>(() => null);

/** Opts a request into automatic retries of transient failures (FR-017), one delay per attempt. */
export interface RetryPolicy {
    readonly delaysMs: readonly number[];
}

export const RETRY_POLICY = new HttpContextToken<RetryPolicy | null>(() => null);
