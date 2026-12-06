/**
 * Every text the account feature shows for an error, a rule or a notice
 * (auth/accounts plan «HTTP and error mapping»): one place, so a rule and
 * its message cannot drift apart and no template invents its own. None of
 * them says or implies whether an email is registered (FR-019).
 */
export const ACCOUNT_MESSAGES = {
    // Field rules (FR-002, FR-003) — shown on submit, next to the field.
    emailRequired: 'Enter your email.',
    emailInvalid: 'Enter an email like name@example.com.',
    emailTooLong: 'An email can be at most 254 characters.',
    passwordRequired: 'Enter the password.',
    passwordTooShort: 'Use at least 8 characters.',
    passwordTooLong: 'Use at most 128 characters.',
    passwordLength: 'Use 8 to 128 characters.',
    passwordRuleHint: '8 to 128 characters. Any characters, spaces included.',
    // API refusals (FR-022).
    passwordTooCommon: 'This password is too common. Choose one that is harder to guess.',
    signUpRefused: 'We could not create an account with these details.',
    invalidCredentials: 'The email or the password is not correct.',
    wrongPassword: 'This password is not correct.',
    emailMismatch: 'This is not the email of this account.',
    tooManyAttemptsLater: 'Too many attempts. Try again in a minute.',
    createdCookiesBlocked:
        'Your account was created, but your browser blocked the sign-in. Allow cookies for this site, then sign in.',
    cookiesBlocked: 'Your browser blocked the sign-in. Allow cookies for this site to sign in.',
    unavailable: 'The account service is unavailable. Everything else keeps working.',
    // PWA FR-022: offline, the account forms say so instead of failing on the network.
    signInNeedsConnection: 'Signing in needs a connection.',
    signUpNeedsConnection: 'Creating an account needs a connection.',
    unknown: 'Something went wrong. Please try again.',
    invalidForm: 'Check the fields marked below.',
    // Session notices (FR-008, FR-010, sync FR-017, sync FR-024).
    // FR-010 (changed 2026-12-05, owner: «Your session ended. Sign in again.»): expired, or ended elsewhere.
    sessionExpired: 'Your session ended. Sign in again.',
    accountDeleted: 'This account no longer exists.',
    notSignedIn: 'You are not signed in.',
    signedOut: 'Signed out.',
    signedOutElsewhere: 'You were signed out in another tab.',
    deletedHere: 'Your account is deleted. This device is signed out.',
    stillSignedIn: 'This device is still signed in.',
    refreshFailed: 'Could not refresh your account status. It may be out of date.',
    signOutFailed: 'Sign-out failed — you are still signed in. Try again.',
    // Confirmations (FR-013, FR-015).
    signedOutOthers: 'Every other device is signed out.',
    passwordChanged: 'Password changed. Every other device is signed out.',
} as const;

/** FR-011: the limit message with the time left; the countdown re-renders it. */
export function tooManyAttemptsMessage(seconds: number): string {
    return `Too many attempts. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
}
