import { HttpContextToken } from '@angular/common/http';

/**
 * Opts a GET request into the response cache (FR-014, FR-015). Entries are
 * grouped by `group` — the search phrase — so eviction drops whole phrases,
 * and expire after `ttlMs` (default: `SEARCH_CONFIG.cacheTtlMs`).
 */
export interface CachePolicy {
    readonly group: string;
    readonly ttlMs?: number;
    /**
     * Whether a successful answer has the shape its caller expects; one that does not is passed on but
     * never kept, so a malformed body is not replayed for the whole TTL (review MEDIUM 3). Absent: kept.
     */
    readonly isValid?: (body: unknown) => boolean;
}

export const CACHE_POLICY = new HttpContextToken<CachePolicy | null>(() => null);

/** Opts a request into automatic retries of transient failures (FR-017), one delay per attempt. */
export interface RetryPolicy {
    readonly delaysMs: readonly number[];
}

export const RETRY_POLICY = new HttpContextToken<RetryPolicy | null>(() => null);

/**
 * Whether a `401 auth.session-expired` / `auth.account-deleted` on this request is reported to
 * `SessionEvents` (auth/accounts, sync FR-017/FR-024). On by default; the start-up session check
 * turns it off because its own effect already handles the answer.
 */
export const REPORTS_SESSION_LOSS = new HttpContextToken<boolean>(() => true);
