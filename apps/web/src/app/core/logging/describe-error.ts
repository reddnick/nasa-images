import { HttpErrorResponse } from '@angular/common/http';

import { isAppError } from '../error/app-error';
import { apiErrorBodySchema } from '../http/api-error.schemas';

/** A log-safe description of a failure: plain data, never a payload. */
export type ErrorDescription = Readonly<Record<string, unknown>>;

/**
 * Describes a failure's cause for `AppLogger` (auth/accounts FR-018, FR-024
 * on the web side): what failed and where, but never a request or response
 * body, a query string, an input value or an error message that may quote
 * one — an account request carries an email and a password. Logging the
 * raw `HttpErrorResponse` or `ZodError` would print all of those.
 */
export function describeError(error: unknown): ErrorDescription {
    if (isAppError(error)) {
        return {
            kind: 'AppError',
            code: error.code,
            ...(error.status === undefined ? {} : { status: error.status }),
            ...(error.apiCode === undefined ? {} : { apiCode: error.apiCode }),
            ...(error.cause === undefined ? {} : { cause: describeError(error.cause) }),
        };
    }
    if (error instanceof HttpErrorResponse) {
        const body = apiErrorBodySchema.safeParse(error.error);
        return {
            kind: 'HttpErrorResponse',
            status: error.status,
            statusText: error.statusText,
            ...(error.url ? { path: pathOf(error.url) } : {}),
            ...(body.success ? { apiCode: body.data.error.code } : {}),
        };
    }
    if (error instanceof Error && 'issues' in error && Array.isArray(error.issues)) {
        return { kind: 'ZodError', issues: error.issues.map(describeIssue) };
    }
    if (error instanceof Error) return { kind: error.name };
    return { kind: typeof error };
}

function pathOf(url: string): string {
    try {
        return new URL(url, 'https://app.invalid').pathname;
    } catch {
        return '(unparseable url)';
    }
}

/** A schema issue: where and which rule — its message and input may quote the value. */
function describeIssue(issue: unknown): ErrorDescription {
    if (typeof issue !== 'object' || issue === null) return {};
    const path = 'path' in issue && Array.isArray(issue.path) ? issue.path.map(String).join('.') : '';
    const code = 'code' in issue && typeof issue.code === 'string' ? issue.code : 'unknown';
    return { path, code };
}
