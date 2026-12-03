/**
 * The one error shape the app reasons about. HTTP failures are mapped to it
 * once, in `core/http/error.interceptor.ts`; stores and effects only ever
 * see an `AppError` and decide what the user reads (FR-018, FR-019).
 *
 * Codes are stable machine strings — tests and the UI switch on them, never
 * on the message.
 */
export type AppErrorCode =
    /** The request never reached a server (status 0): offline, DNS, CORS, abort. */
    | 'network.offline'
    /** The server answered 429 or 5xx — temporary, worth a retry (FR-017). */
    | 'network.unavailable'
    /** The server rejected the request (other 4xx) — retrying will not help. */
    | 'request.rejected'
    /** The answer arrived but did not match the schema we validate at the boundary. */
    | 'response.invalid'
    | 'unknown';

/** One field the account API refused (`validation.failed`, `auth.password-too-common` details). */
export interface FieldIssue {
    readonly field: string;
    readonly message: string;
}

export interface AppError {
    readonly code: AppErrorCode;
    /** Plain language for the user; never contains server output. */
    readonly message: string;
    /** HTTP status when there was one. */
    readonly status?: number;
    /**
     * The stable machine code of our own API's error envelope (auth/accounts FR-022), e.g.
     * `auth.invalid-credentials`. Absent for answers without the envelope (the NASA API).
     */
    readonly apiCode?: string;
    /** Per-field refusals from the envelope's `details`; present only with `apiCode`. */
    readonly fieldIssues?: readonly FieldIssue[];
    /** When a limit lifts (FR-011): `details.retryAfterSeconds`, else the `Retry-After` header. */
    readonly retryAfterSeconds?: number;
    /** Whether an automatic retry is reasonable — drives `retry.interceptor.ts`. */
    readonly retryable: boolean;
    /** The original failure, for logging only — never rendered. */
    readonly cause?: unknown;
}

const MESSAGES: Readonly<Record<AppErrorCode, string>> = {
    'network.offline': 'You appear to be offline. Check your connection and try again.',
    'network.unavailable': 'The image library is busy or unavailable right now. Please try again.',
    'request.rejected': 'The image library rejected this request.',
    'response.invalid': 'The image library answered in a way this app does not understand.',
    unknown: 'Something went wrong. Please try again.',
};

/** What the error interceptor read from our API's error envelope. */
export interface ApiErrorFields {
    readonly apiCode: string;
    readonly fieldIssues: readonly FieldIssue[];
    readonly retryAfterSeconds?: number;
}

export function createAppError(
    code: AppErrorCode,
    details: { readonly status?: number; readonly cause?: unknown; readonly api?: ApiErrorFields } = {},
): AppError {
    const { api } = details;
    return {
        code,
        message: MESSAGES[code],
        retryable: code === 'network.offline' || code === 'network.unavailable',
        ...(details.status === undefined ? {} : { status: details.status }),
        ...(api === undefined ? {} : { apiCode: api.apiCode, fieldIssues: api.fieldIssues }),
        ...(api?.retryAfterSeconds === undefined ? {} : { retryAfterSeconds: api.retryAfterSeconds }),
        ...(details.cause === undefined ? {} : { cause: details.cause }),
    };
}

export function isAppError(value: unknown): value is AppError {
    return (
        typeof value === 'object' &&
        value !== null &&
        'code' in value &&
        'message' in value &&
        'retryable' in value &&
        typeof value.code === 'string'
    );
}

/** For `catchError` in effects: anything that is not already an `AppError` becomes `unknown`. */
export function toAppError(error: unknown): AppError {
    return isAppError(error) ? error : createAppError('unknown', { cause: error });
}

/**
 * The `cause` is a class instance (HttpErrorResponse, ZodError) and must not
 * enter an action or the store (ADR-0002: serialisable only). Effects log it
 * and dispatch the rest.
 */
export function withoutCause(error: AppError): AppError {
    const { cause: _cause, ...serialisable } = error;
    return serialisable;
}
