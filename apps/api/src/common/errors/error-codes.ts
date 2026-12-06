/** Codes shared by every domain; each domain adds its own `{Domain}ErrorCode`. */
export const CommonErrorCode = {
    ValidationFailed: 'validation.failed',
    Internal: 'internal.error',
    BadRequest: 'http.bad-request',
    Unauthorized: 'http.unauthorized',
    Forbidden: 'http.forbidden',
    NotFound: 'http.not-found',
    MethodNotAllowed: 'http.method-not-allowed',
    PayloadTooLarge: 'http.payload-too-large',
    UnsupportedMediaType: 'http.unsupported-media-type',
    TooManyRequests: 'http.too-many-requests',
    Http: 'http.error',
    // Review of chore/deploy, 2026-12-06: the database did not answer within DATABASE_TIMEOUT_MS (503).
    DatabaseUnavailable: 'database.unavailable',
} as const;
export type CommonErrorCode = (typeof CommonErrorCode)[keyof typeof CommonErrorCode];

/** One entry of `details` on a `validation.failed` error. */
export interface FieldIssue {
    readonly path: string;
    readonly message: string;
}
