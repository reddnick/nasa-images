import { createSelector } from '@ngrx/store';

import { AccountError } from '../data/account-errors';
import { ACCOUNT_MESSAGES } from '../data/account-messages';
import { Account } from '../data/account.models';

import { accountFeature, Operation, SignedOutReason } from './account.reducer';

export const {
    selectSession,
    selectSignIn,
    selectSignUp,
    selectSignOut,
    selectSignOutOthers,
    selectChangePassword,
    selectDeleteAccount,
} = accountFeature;

/**
 * PWA FR-015: an account form is being submitted — sign-in, sign-up, a password change or the deletion;
 * a new version waits for its answer.
 */
export const selectIsSubmitting = createSelector(
    selectSignIn,
    selectSignUp,
    selectChangePassword,
    selectDeleteAccount,
    (...operations: Operation[]): boolean => operations.some(operation => operation.status === 'pending'),
);

export const selectAccount = createSelector(selectSession, (session): Account | null =>
    session.status === 'signed-in' ? session.account : null,
);

export const selectIsSignedIn = createSelector(selectSession, (session): boolean => session.status === 'signed-in');

/** What the header's account menu renders (FR-009) — one state per session status. */
export type AccountHeader =
    | { readonly status: 'checking' }
    | { readonly status: 'signed-out' }
    | { readonly status: 'signed-in'; readonly email: string }
    | { readonly status: 'unavailable' };

export const selectAccountHeader = createSelector(selectSession, (session): AccountHeader => {
    switch (session.status) {
        case 'signed-in':
            return { status: 'signed-in', email: session.account.email };
        case 'signed-out':
            return { status: 'signed-out' };
        default:
            return { status: session.status };
    }
});

const NOTICE_BY_REASON: Readonly<Partial<Record<SignedOutReason, string>>> = {
    'session-expired': ACCOUNT_MESSAGES.sessionExpired,
    'account-deleted': ACCOUNT_MESSAGES.accountDeleted,
    'signed-out-elsewhere': ACCOUNT_MESSAGES.signedOutElsewhere,
    // FR-010 (changed 2026-12-05): the deleting tab's own words.
    'deleted-elsewhere': ACCOUNT_MESSAGES.deletedHere,
};

/** Why this device was signed out without asking (FR-008, FR-010, sync FR-017/FR-024), or `null`. */
export const selectSessionNotice = createSelector(selectSession, (session): string | null =>
    session.status === 'signed-out' ? (NOTICE_BY_REASON[session.reason] ?? null) : null,
);

export interface SignInView {
    readonly operation: Operation;
    /** Shown above the form when the session ended on its own. */
    readonly notice: string | null;
}

export const selectSignInView = createSelector(selectSignIn, selectSessionNotice, (operation, notice): SignInView => ({
    operation,
    notice,
}));

export interface SignUpView {
    readonly operation: Operation;
}

export const selectSignUpView = createSelector(selectSignUp, (operation): SignUpView => ({ operation }));

/** The account page's four states; `signed-out` only for the moment before the guard sends it away. */
export type AccountPageView =
    | { readonly status: 'loading' }
    | { readonly status: 'error'; readonly error: AccountError }
    | { readonly status: 'signed-out' }
    | {
          readonly status: 'ready';
          readonly account: Account;
          readonly signOut: Operation;
          readonly signOutOthers: Operation;
          readonly changePassword: Operation;
          readonly deleteAccount: Operation;
      };

export const selectAccountPageView = createSelector(
    selectSession,
    selectSignOut,
    selectSignOutOthers,
    selectChangePassword,
    selectDeleteAccount,
    (session, signOut, signOutOthers, changePassword, deleteAccount): AccountPageView => {
        switch (session.status) {
            case 'checking':
                return { status: 'loading' };
            case 'unavailable':
                return { status: 'error', error: session.error };
            case 'signed-out':
                return { status: 'signed-out' };
            case 'signed-in':
                return {
                    status: 'ready',
                    account: session.account,
                    signOut,
                    signOutOthers,
                    changePassword,
                    deleteAccount,
                };
        }
    },
);
