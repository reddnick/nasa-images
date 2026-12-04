import { HttpStatus } from '@nestjs/common';

import { AppException } from '../../common/errors/app.exception.js';

/** FR-022: every account error carries one of these stable reasons. */
export const AuthErrorCode = {
    PasswordTooCommon: 'auth.password-too-common',
    SignUpRefused: 'auth.sign-up-refused',
    InvalidCredentials: 'auth.invalid-credentials',
    WrongPassword: 'auth.wrong-password',
    EmailMismatch: 'auth.email-mismatch',
    TooManyAttempts: 'auth.too-many-attempts',
    NotSignedIn: 'auth.not-signed-in',
    SessionExpired: 'auth.session-expired',
    AccountDeleted: 'auth.account-deleted',
} as const;
export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];

export const AuthErrors = {
    passwordTooCommon: (field: string): AppException =>
        new AppException(
            HttpStatus.UNPROCESSABLE_ENTITY,
            AuthErrorCode.PasswordTooCommon,
            'This password is one of the most common passwords. Choose another.',
            { details: [{ path: field, message: 'This password is too common.' }] },
        ),
    // FR-004, FR-019: the one message for every refused sign-up not about the password.
    signUpRefused: (): AppException =>
        new AppException(
            HttpStatus.CONFLICT,
            AuthErrorCode.SignUpRefused,
            'This account could not be created. Sign in, or use a different email.',
        ),
    // FR-012: the same for an unknown email and a wrong password.
    invalidCredentials: (): AppException =>
        new AppException(HttpStatus.UNAUTHORIZED, AuthErrorCode.InvalidCredentials, 'Wrong email or password.'),
    wrongPassword: (): AppException =>
        new AppException(HttpStatus.FORBIDDEN, AuthErrorCode.WrongPassword, 'The password is not correct.'),
    emailMismatch: (): AppException =>
        new AppException(
            HttpStatus.FORBIDDEN,
            AuthErrorCode.EmailMismatch,
            "The email does not match this account's email.",
        ),
    // FR-011: a limited request says when to try again.
    tooManyAttempts: (retryAfterMs: number): AppException => {
        const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
        return new AppException(
            HttpStatus.TOO_MANY_REQUESTS,
            AuthErrorCode.TooManyAttempts,
            `Too many attempts. Try again in ${retryAfterSeconds} s.`,
            { details: { retryAfterSeconds }, headers: { 'Retry-After': String(retryAfterSeconds) } },
        );
    },
    notSignedIn: (): AppException =>
        new AppException(HttpStatus.UNAUTHORIZED, AuthErrorCode.NotSignedIn, 'Not signed in.'),
    sessionExpired: (): AppException =>
        new AppException(
            HttpStatus.UNAUTHORIZED,
            AuthErrorCode.SessionExpired,
            'Your session has ended. Sign in again.',
        ),
    accountDeleted: (): AppException =>
        new AppException(HttpStatus.UNAUTHORIZED, AuthErrorCode.AccountDeleted, 'This account no longer exists.'),
} as const;
