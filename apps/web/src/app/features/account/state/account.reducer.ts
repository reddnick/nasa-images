import { createFeature, createReducer, on } from '@ngrx/store';

import { AccountError } from '../data/account-errors';
import { Account, DeletionConfirmation } from '../data/account.models';

// The actions import this file's types only (`import type`), so there is no runtime cycle.
import { accountActions } from './account.actions';

export const ACCOUNT_FEATURE_KEY = 'account';

/** Why this device is not signed in (auth/accounts plan «Web › State»). */
export type SignedOutReason =
    /** Never signed in on this device, or not signed in at start-up. */
    | 'none'
    /** By this tab. */
    | 'signed-out'
    /** Another tab of this profile (FR-010). */
    | 'signed-out-elsewhere'
    /**
     * The account was deleted in another tab of this profile (FR-010, FR-016, changed 2026-12-05): said in
     * the deleting tab's words; what happens to the synced copy is that tab's decision alone.
     */
    | 'deleted-elsewhere'
    /** FR-008; sync FR-017: keep the data, ask to sign in again. */
    | 'session-expired'
    /** Deleted from another device; sync FR-024. */
    | 'account-deleted'
    /** FR-016, from this device. */
    | 'deleted-here';

/** How a deletion was confirmed (FR-016, FR-017). */
export type DeletionWay = DeletionConfirmation['confirmation'];

/** Every reason but a deletion from this device, which also says how it was confirmed. */
export type AbsentReason = Exclude<SignedOutReason, 'deleted-here'>;

export type Session =
    | { readonly status: 'checking' }
    | { readonly status: 'signed-in'; readonly account: Account }
    | { readonly status: 'signed-out'; readonly reason: AbsentReason }
    /** Sync FR-021 (accounts FR-016): by password the device is left without the data, by email it keeps it. */
    | { readonly status: 'signed-out'; readonly reason: 'deleted-here'; readonly way: DeletionWay }
    | { readonly status: 'unavailable'; readonly error: AccountError };

export type Operation =
    | { readonly status: 'idle' }
    | { readonly status: 'pending' }
    | { readonly status: 'failed'; readonly error: AccountError }
    | { readonly status: 'succeeded' };

export type OperationName = 'signIn' | 'signUp' | 'signOut' | 'signOutOthers' | 'changePassword' | 'deleteAccount';

export interface AccountState {
    readonly session: Session;
    readonly signIn: Operation;
    readonly signUp: Operation;
    readonly signOut: Operation;
    readonly signOutOthers: Operation;
    readonly changePassword: Operation;
    readonly deleteAccount: Operation;
}

const IDLE: Operation = { status: 'idle' };
const PENDING: Operation = { status: 'pending' };
const SUCCEEDED: Operation = { status: 'succeeded' };
const failed = (error: AccountError): Operation => ({ status: 'failed', error });

const NO_OPERATIONS: Omit<AccountState, 'session'> = {
    signIn: IDLE,
    signUp: IDLE,
    signOut: IDLE,
    signOutOthers: IDLE,
    changePassword: IDLE,
    deleteAccount: IDLE,
};

export const initialAccountState: AccountState = { session: { status: 'checking' }, ...NO_OPERATIONS };

/** Another person's (or no) account now: nothing of the previous one's forms survives. */
const signedOut = (reason: AbsentReason): AccountState => ({
    session: { status: 'signed-out', reason },
    ...NO_OPERATIONS,
});

const signedIn = (account: Account): AccountState => ({ session: { status: 'signed-in', account }, ...NO_OPERATIONS });

/**
 * Pure transitions over the session union and six operations. Only
 * serialisable data: the account keeps ISO strings and no password ever
 * enters the state (FR-018).
 */
export const accountFeature = createFeature({
    name: ACCOUNT_FEATURE_KEY,
    reducer: createReducer<AccountState>(
        initialAccountState,

        // A retry after "unavailable" shows progress again; any other re-check is silent, so the
        // header does not flicker and the guards do not wait on a session they already know.
        on(accountActions.sessionCheckRequested, (state): AccountState =>
            state.session.status === 'unavailable' ? { ...state, session: { status: 'checking' } } : state,
        ),
        on(accountActions.sessionConfirmed, (state, { account }): AccountState =>
            state.session.status === 'signed-in' && state.session.account.id === account.id
                ? { ...state, session: { status: 'signed-in', account } }
                : signedIn(account),
        ),
        on(accountActions.sessionAbsent, (state, { reason }): AccountState => {
            // "Signed out" or "deleted" in another tab is news only to a tab that was signed in.
            const isFromOtherTab = reason === 'signed-out-elsewhere' || reason === 'deleted-elsewhere';
            const effective = isFromOtherTab && state.session.status !== 'signed-in' ? 'none' : reason;
            return state.session.status === 'signed-out' && effective === 'none' ? state : signedOut(effective);
        }),
        // A failed re-check keeps what is known (the reportRefreshFailure effect says so and it is logged);
        // only a session nobody knows yet becomes "unavailable".
        on(accountActions.sessionCheckFailed, (state, { error }): AccountState =>
            state.session.status === 'checking' ? { ...state, session: { status: 'unavailable', error } } : state,
        ),
        on(accountActions.sessionLost, (_state, { reason }): AccountState => signedOut(reason)),

        on(accountActions.signInSubmitted, (state): AccountState => ({ ...state, signIn: PENDING })),
        on(accountActions.signInSucceeded, (_state, { account }): AccountState => ({
            ...signedIn(account),
            signIn: SUCCEEDED,
        })),
        on(accountActions.signInFailed, (state, { error }): AccountState => ({ ...state, signIn: failed(error) })),
        on(accountActions.signInCancelled, (state): AccountState => ({ ...state, signIn: IDLE })),

        on(accountActions.signUpSubmitted, (state): AccountState => ({ ...state, signUp: PENDING })),
        on(accountActions.signUpSucceeded, (_state, { account }): AccountState => ({
            ...signedIn(account),
            signUp: SUCCEEDED,
        })),
        on(accountActions.signUpFailed, (state, { error }): AccountState => ({ ...state, signUp: failed(error) })),
        on(accountActions.signUpCancelled, (state): AccountState => ({ ...state, signUp: IDLE })),

        on(accountActions.signOutRequested, (state): AccountState => ({ ...state, signOut: PENDING })),
        on(accountActions.signOutCancelled, (state): AccountState => ({ ...state, signOut: IDLE })),
        on(accountActions.signedOut, (): AccountState => ({ ...signedOut('signed-out'), signOut: SUCCEEDED })),
        on(accountActions.signOutFailed, (state, { error }): AccountState => ({ ...state, signOut: failed(error) })),

        on(accountActions.signOutOthersRequested, (state): AccountState => ({ ...state, signOutOthers: PENDING })),
        on(accountActions.signOutOthersSucceeded, (state): AccountState => ({ ...state, signOutOthers: SUCCEEDED })),
        on(accountActions.signOutOthersFailed, (state, { error }): AccountState => ({
            ...state,
            signOutOthers: failed(error),
        })),

        on(accountActions.passwordChangeSubmitted, (state): AccountState => ({ ...state, changePassword: PENDING })),
        on(accountActions.passwordChangeSucceeded, (state): AccountState => ({ ...state, changePassword: SUCCEEDED })),
        on(accountActions.passwordChangeFailed, (state, { error }): AccountState => ({
            ...state,
            changePassword: failed(error),
        })),

        on(accountActions.deletionSubmitted, (state): AccountState => ({ ...state, deleteAccount: PENDING })),
        on(accountActions.accountDeleted, (_state, { way }): AccountState => ({
            session: { status: 'signed-out', reason: 'deleted-here', way },
            ...NO_OPERATIONS,
            deleteAccount: SUCCEEDED,
        })),
        on(accountActions.deletionFailed, (state, { error }): AccountState => ({
            ...state,
            deleteAccount: failed(error),
        })),

        // A pending request is not forgotten by leaving its form: its answer still has to land.
        on(accountActions.operationReset, (state, { operation }): AccountState =>
            state[operation].status === 'pending' ? state : { ...state, [operation]: IDLE },
        ),
    ),
});

export const accountReducer = accountFeature.reducer;
