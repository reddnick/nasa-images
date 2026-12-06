import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { ApiErrorFields, AppError, AppErrorCode, createAppError, FieldIssue } from '../error/app-error';
import { NETWORK_ONLINE_NOW } from '../lifecycle/online.token';

import { apiErrorBodySchema, apiFieldIssueSchema, apiRetryDetailsSchema } from './api-error.schemas';

/**
 * Maps every `HttpErrorResponse` to an `AppError` (FR-018). Registered
 * innermost, so the cache and retry interceptors already see `AppError`s
 * and can read `retryable` instead of re-deriving it from status codes.
 *
 * Our own API answers with an error envelope (auth/accounts FR-022): its
 * stable `code`, field issues and retry delay are kept; its `message` is
 * not — the user reads the app's text. The NASA API has no envelope and
 * maps by status alone.
 */
export const errorInterceptor: HttpInterceptorFn = (request, next) => {
    const isOnlineNow = inject(NETWORK_ONLINE_NOW);
    return next(request).pipe(catchError((error: unknown) => throwError(() => toAppErrorFromHttp(error, isOnlineNow))));
};

/** The status of the Angular worker's own answer to a request it could not send (`safeFetch`, ADR-0010). */
const WORKER_COULD_NOT_SEND = 504;

function toAppErrorFromHttp(error: unknown, isOnlineNow: () => boolean): AppError {
    if (!(error instanceof HttpErrorResponse)) {
        return createAppError('unknown', { cause: error });
    }
    const api = readApiError(error);
    // PWA FR-019 (QA 2026-12-06 BUGs 6, 7): offline, the worker answers a request it could not send with a
    // `504` of its own — that is the missing connection, not a busy service.
    const isOffline = error.status === WORKER_COULD_NOT_SEND && api === null && !isOnlineNow();
    return createAppError(isOffline ? 'network.offline' : codeForStatus(error.status), {
        status: error.status,
        cause: error,
        ...(api === null ? {} : { api }),
    });
}

function codeForStatus(status: number): AppErrorCode {
    if (status === 0) return 'network.offline';
    if (status === 429 || status >= 500) return 'network.unavailable';
    if (status >= 400) return 'request.rejected';
    return 'unknown';
}

function readApiError(error: HttpErrorResponse): ApiErrorFields | null {
    const body = apiErrorBodySchema.safeParse(error.error);
    if (!body.success) return null;
    const { code, details } = body.data.error;
    const retryAfterSeconds = retryAfterFrom(details) ?? retryAfterFromHeader(error.headers.get('Retry-After'));
    return {
        apiCode: code,
        fieldIssues: fieldIssuesFrom(details),
        ...(retryAfterSeconds === null ? {} : { retryAfterSeconds }),
    };
}

function fieldIssuesFrom(details: unknown): readonly FieldIssue[] {
    if (!Array.isArray(details)) return [];
    return details.flatMap((detail: unknown) => {
        const issue = apiFieldIssueSchema.safeParse(detail);
        return issue.success ? [{ field: issue.data.path, message: issue.data.message }] : [];
    });
}

function retryAfterFrom(details: unknown): number | null {
    const parsed = apiRetryDetailsSchema.safeParse(details);
    return parsed.success ? parsed.data.retryAfterSeconds : null;
}

/** `Retry-After` in delta-seconds; an HTTP date is not sent by our API and is ignored. */
function retryAfterFromHeader(value: string | null): number | null {
    if (value === null || !/^\d+$/.test(value.trim())) return null;
    return Number(value.trim());
}
