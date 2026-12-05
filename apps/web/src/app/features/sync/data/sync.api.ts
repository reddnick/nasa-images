import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { mergeMap, Observable, of, throwError, timeout } from 'rxjs';

import { ACCOUNT_API_BASE_URL } from '../../../core/config/account-api-base-url.token';
import { AppError, createAppError } from '../../../core/error/app-error';
import { AppLogger } from '../../../core/logging/app-logger';

import {
    pullEnvelopeSchema,
    PullResult,
    pushEnvelopeSchema,
    PushResult,
    readPullRecords,
    SYNC_DATA_VERSION,
    WireChange,
} from './sync.schemas';

/**
 * A sync request with no answer by then fails as "unavailable" (FR-016) and
 * is aborted. Longer than the account calls': a full batch is about 250 kB.
 */
export const SYNC_REQUEST_TIMEOUT_MS = 30_000;

/**
 * The only place that talks to `/sync/changes` (sync plan «API contract»):
 * one method per route. Every call sends the session cookie, so the session
 * interceptor reports a lost session (FR-017, FR-024); retries are sync's
 * own back-off (FR-016), not the HTTP layer's. Every answer is validated
 * (FR-026): a push answer whole; a pull page strictly, then record by
 * record — a record this version cannot read is skipped and logged, so one
 * such record never stalls sync (re-review 2026-12-05). Errors are
 * `AppError`s; map them with `toSyncFailure`.
 */
@Injectable({ providedIn: 'root' })
export class SyncApi {
    private readonly http = inject(HttpClient);
    private readonly baseUrl = inject(ACCOUNT_API_BASE_URL);
    private readonly logger = inject(AppLogger);

    /** FR-008, FR-015: the changes, sent with the device's clock at the moment of sending (ADR-0009). */
    push(changes: readonly WireChange[], sentAt: number): Observable<PushResult> {
        const body = { dataVersion: SYNC_DATA_VERSION, sentAt, changes };
        return this.limit(this.http.post<unknown>(this.url(), body, { withCredentials: true })).pipe(
            mergeMap(answer => {
                const parsed = pushEnvelopeSchema.safeParse(answer);
                if (!parsed.success) return throwError(() => unreadable(parsed.error));
                return checkedVersion(parsed.data.data);
            }),
        );
    }

    /** FR-009: one page of the records changed after `since`, in `seq` order. */
    pull(since: number, limit: number): Observable<PullResult> {
        const params = new HttpParams().set('since', since).set('limit', limit).set('dataVersion', SYNC_DATA_VERSION);
        return this.limit(this.http.get<unknown>(this.url(), { params, withCredentials: true })).pipe(
            mergeMap(answer => {
                const parsed = pullEnvelopeSchema.safeParse(answer);
                if (!parsed.success) return throwError(() => unreadable(parsed.error));
                // FR-026: a newer version first — its records may be unreadable here for that very reason.
                return checkedVersion(parsed.data.data);
            }),
            mergeMap(page => {
                const { records, skipped } = readPullRecords(page.records);
                if (skipped.length > 0) {
                    // The record stays in the account; this device neither applies, overwrites nor removes it.
                    this.logger.warn('Sync skipped records this version cannot read', { skipped });
                }
                const read: PullResult = { ...page, records };
                if (!isPageAfter(read, since)) {
                    return throwError(() => unreadable(new Error('The page is not the records after the cursor')));
                }
                return of(read);
            }),
        );
    }

    private url(): string {
        return `${this.baseUrl}/sync/changes`;
    }

    /** Unsubscribing on timeout aborts the request. */
    private limit<T>(request: Observable<T>): Observable<T> {
        return request.pipe(
            timeout({
                first: SYNC_REQUEST_TIMEOUT_MS,
                with: () => throwError(() => createAppError('network.unavailable')),
            }),
        );
    }
}

function unreadable(cause: unknown): AppError {
    return createAppError('response.invalid', { cause });
}

/**
 * FR-026: an answer in a newer data version than this app speaks means the
 * same as the server's `409 sync.client-outdated` — stop and ask to reload —
 * so it is raised with that code and maps the same way.
 */
function checkedVersion<T extends { readonly dataVersion: number }>(answer: T): Observable<T> {
    if (answer.dataVersion > SYNC_DATA_VERSION) {
        return throwError(() =>
            createAppError('response.invalid', { api: { apiCode: 'sync.client-outdated', fieldIssues: [] } }),
        );
    }
    return of(answer);
}

/** FR-009: the cursor never goes back, and every record lies after `since`, up to the cursor, in order. */
function isPageAfter(page: PullResult, since: number): boolean {
    if (page.cursor < since) return false;
    let previous = since;
    for (const record of page.records) {
        if (record.seq <= previous || record.seq > page.cursor) return false;
        previous = record.seq;
    }
    return true;
}
