import { AppError, createAppError } from '../../../core/error/app-error';

import { AccountErrorReason, toAccountError } from './account-errors';
import { ACCOUNT_MESSAGES } from './account-messages';

function apiError(status: number, apiCode: string, extra: Partial<AppError> = {}): AppError {
    const code = status === 429 || status >= 500 ? 'network.unavailable' : 'request.rejected';
    return { ...createAppError(code, { status, api: { apiCode, fieldIssues: [] } }), ...extra };
}

describe('toAccountError', () => {
    it.each<[string, AppError, AccountErrorReason, string]>([
        ['sign-up refused', apiError(409, 'auth.sign-up-refused'), 'sign-up-refused', ACCOUNT_MESSAGES.signUpRefused],
        [
            'invalid credentials',
            apiError(401, 'auth.invalid-credentials'),
            'invalid-credentials',
            ACCOUNT_MESSAGES.invalidCredentials,
        ],
        ['wrong password', apiError(403, 'auth.wrong-password'), 'wrong-password', ACCOUNT_MESSAGES.wrongPassword],
        ['email mismatch', apiError(403, 'auth.email-mismatch'), 'email-mismatch', ACCOUNT_MESSAGES.emailMismatch],
        ['session expired', apiError(401, 'auth.session-expired'), 'session-ended', ACCOUNT_MESSAGES.sessionExpired],
        ['account deleted', apiError(401, 'auth.account-deleted'), 'session-ended', ACCOUNT_MESSAGES.accountDeleted],
        ['not signed in', apiError(401, 'auth.not-signed-in'), 'session-ended', ACCOUNT_MESSAGES.notSignedIn],
        ['offline', createAppError('network.offline', { status: 0 }), 'unavailable', ACCOUNT_MESSAGES.unavailable],
        ['a 503', createAppError('network.unavailable', { status: 503 }), 'unavailable', ACCOUNT_MESSAGES.unavailable],
        ['a 500 with the envelope', apiError(500, 'internal.error'), 'unavailable', ACCOUNT_MESSAGES.unavailable],
        ['a timeout', createAppError('network.unavailable'), 'unavailable', ACCOUNT_MESSAGES.unavailable],
        ['a bad body', createAppError('response.invalid'), 'unknown', ACCOUNT_MESSAGES.unknown],
        ['anything else', createAppError('unknown'), 'unknown', ACCOUNT_MESSAGES.unknown],
        ['an unknown API code', apiError(404, 'http.not-found'), 'unknown', ACCOUNT_MESSAGES.unknown],
    ])('FR-022: %s maps to one reason and one message', (_name, error, reason, message) => {
        expect(toAccountError(error)).toEqual({ reason, message, fieldIssues: [], retryAfterSeconds: null });
    });

    it('FR-011: too many attempts carries the delay and says when to try again', () => {
        const error = toAccountError(apiError(429, 'auth.too-many-attempts', { retryAfterSeconds: 30 }));
        expect(error).toMatchObject({ reason: 'too-many-attempts', retryAfterSeconds: 30 });
        expect(error.message).toBe('Too many attempts. Try again in 30 seconds.');
    });

    it('FR-011 (changed 2026-12-04): the general throttle counts down like an attempt limit', () => {
        const error = toAccountError(apiError(429, 'http.too-many-requests', { retryAfterSeconds: 12 }));
        expect(error).toMatchObject({ reason: 'too-many-attempts', retryAfterSeconds: 12 });
        expect(error.message).toBe('Too many attempts. Try again in 12 seconds.');
    });

    it('FR-011: too many attempts without a delay still says to wait', () => {
        const error = toAccountError(apiError(429, 'auth.too-many-attempts'));
        expect(error).toMatchObject({ reason: 'too-many-attempts', retryAfterSeconds: null });
        expect(error.message).toBe(ACCOUNT_MESSAGES.tooManyAttemptsLater);
    });

    it('FR-002, FR-003: validation.failed names the client rule of each refused field', () => {
        const error = toAccountError(
            apiError(422, 'validation.failed', {
                fieldIssues: [
                    { field: 'email', message: 'server text' },
                    { field: 'password', message: 'server text' },
                ],
            }),
        );
        expect(error.reason).toBe('invalid');
        expect(error.fieldIssues).toEqual([
            { field: 'email', message: ACCOUNT_MESSAGES.emailInvalid },
            { field: 'password', message: ACCOUNT_MESSAGES.passwordLength },
        ]);
        expect(JSON.stringify(error)).not.toContain('server text');
    });

    it('FR-003: a common password is named on the field the API points at', () => {
        const error = toAccountError(
            apiError(422, 'auth.password-too-common', { fieldIssues: [{ field: 'newPassword', message: 'x' }] }),
        );
        expect(error).toMatchObject({
            reason: 'password-too-common',
            message: ACCOUNT_MESSAGES.passwordTooCommon,
            fieldIssues: [{ field: 'newPassword', message: ACCOUNT_MESSAGES.passwordTooCommon }],
        });
    });

    it('FR-004, FR-012, FR-019: no message says or implies whether an email is registered', () => {
        const texts: readonly string[] = Object.values(ACCOUNT_MESSAGES);
        for (const text of texts) {
            expect(text).not.toMatch(/registered|already (exists|in use|taken)|no account|unknown email|not found/i);
        }
        expect(toAccountError(apiError(401, 'auth.invalid-credentials')).message).toBe(
            'The email or the password is not correct.',
        );
    });
});
