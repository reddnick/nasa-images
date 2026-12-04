import { AppError, FieldIssue } from '../../../core/error/app-error';

import { ACCOUNT_MESSAGES, tooManyAttemptsMessage } from './account-messages';

/** FR-022: one stable reason per thing the user can act on. */
export type AccountErrorReason =
    | 'invalid'
    | 'password-too-common'
    | 'sign-up-refused'
    | 'invalid-credentials'
    | 'wrong-password'
    | 'email-mismatch'
    | 'too-many-attempts'
    | 'session-ended'
    | 'cookies-blocked'
    | 'unavailable'
    | 'unknown';

/** What an account view shows for a failure — serialisable, it lives in NgRx state. */
export interface AccountError {
    readonly reason: AccountErrorReason;
    readonly message: string;
    readonly fieldIssues: readonly FieldIssue[];
    /** FR-011: seconds until a limit lifts, when the API said so. */
    readonly retryAfterSeconds: number | null;
}

const BY_API_CODE: Readonly<Record<string, readonly [AccountErrorReason, string]>> = {
    'auth.sign-up-refused': ['sign-up-refused', ACCOUNT_MESSAGES.signUpRefused],
    'auth.invalid-credentials': ['invalid-credentials', ACCOUNT_MESSAGES.invalidCredentials],
    'auth.wrong-password': ['wrong-password', ACCOUNT_MESSAGES.wrongPassword],
    'auth.email-mismatch': ['email-mismatch', ACCOUNT_MESSAGES.emailMismatch],
    'auth.session-expired': ['session-ended', ACCOUNT_MESSAGES.sessionExpired],
    'auth.account-deleted': ['session-ended', ACCOUNT_MESSAGES.accountDeleted],
    'auth.not-signed-in': ['session-ended', ACCOUNT_MESSAGES.notSignedIn],
};

/** The client rule for a field the server refused (FR-002, FR-003) — never the server's text. */
const RULE_BY_FIELD: Readonly<Record<string, string>> = {
    email: ACCOUNT_MESSAGES.emailInvalid,
    password: ACCOUNT_MESSAGES.passwordLength,
    newPassword: ACCOUNT_MESSAGES.passwordLength,
    currentPassword: ACCOUNT_MESSAGES.passwordRequired,
};

export function accountError(reason: AccountErrorReason, message: string): AccountError {
    return { reason, message, fieldIssues: [], retryAfterSeconds: null };
}

/**
 * Maps an `AppError` from the account API to what the user reads
 * (auth/accounts plan «HTTP and error mapping»). "Unavailable" is decided
 * here: no answer, a timeout or any `5xx` (FR-022, API contract).
 */
export function toAccountError(error: AppError): AccountError {
    const status = error.status ?? 0;
    if (error.code === 'network.offline' || status >= 500 || (error.code === 'network.unavailable' && !error.apiCode)) {
        return accountError('unavailable', ACCOUNT_MESSAGES.unavailable);
    }
    switch (error.apiCode) {
        case 'validation.failed':
            return {
                ...accountError('invalid', ACCOUNT_MESSAGES.invalidForm),
                fieldIssues: (error.fieldIssues ?? []).map(issue => ({
                    field: issue.field,
                    message: RULE_BY_FIELD[issue.field] ?? ACCOUNT_MESSAGES.invalidForm,
                })),
            };
        case 'auth.password-too-common':
            return {
                ...accountError('password-too-common', ACCOUNT_MESSAGES.passwordTooCommon),
                fieldIssues: (error.fieldIssues ?? []).map(issue => ({
                    field: issue.field,
                    message: ACCOUNT_MESSAGES.passwordTooCommon,
                })),
            };
        // The general per-source throttle (FR-011, changed 2026-12-04) reads the same to the user.
        case 'auth.too-many-attempts':
        case 'http.too-many-requests': {
            const seconds = error.retryAfterSeconds ?? null;
            return {
                ...accountError(
                    'too-many-attempts',
                    seconds === null ? ACCOUNT_MESSAGES.tooManyAttemptsLater : tooManyAttemptsMessage(seconds),
                ),
                retryAfterSeconds: seconds,
            };
        }
    }
    const known = error.apiCode ? BY_API_CODE[error.apiCode] : undefined;
    return known ? accountError(known[0], known[1]) : accountError('unknown', ACCOUNT_MESSAGES.unknown);
}
