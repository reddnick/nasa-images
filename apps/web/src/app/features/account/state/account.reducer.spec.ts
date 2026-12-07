import { Action } from '@ngrx/store';

import { accountError } from '../data/account-errors';
import { Account } from '../data/account.models';

import { accountActions } from './account.actions';
import { AccountState, accountReducer, initialAccountState, OperationName, Session } from './account.reducer';

const ANN: Account = {
    id: 'a1',
    email: 'ann@example.com',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastSignInAt: '2026-12-04T08:30:00.000Z',
};
const BOB: Account = { ...ANN, id: 'b2', email: 'bob@example.com' };
const UNAVAILABLE = accountError('unavailable', 'x');
const WRONG = accountError('wrong-password', 'x');

const SESSIONS: Readonly<Record<Session['status'], Session>> = {
    checking: { status: 'checking' },
    'signed-in': { status: 'signed-in', account: ANN },
    'signed-out': { status: 'signed-out', reason: 'none' },
    unavailable: { status: 'unavailable', error: UNAVAILABLE },
};
const ALL_SESSIONS = Object.values(SESSIONS);
const withSession = (session: Session, extra: Partial<AccountState> = {}): AccountState => ({
    ...initialAccountState,
    session,
    ...extra,
});
const reduce = (state: AccountState, ...actions: Action[]): AccountState =>
    actions.reduce((current, action) => accountReducer(current, action), state);

describe('account reducer', () => {
    it('FR-008: starts checking, every operation idle', () => {
        expect(accountReducer(undefined, { type: '@@init' })).toEqual(initialAccountState);
        expect(initialAccountState.session).toEqual({ status: 'checking' });
    });

    describe('session check', () => {
        it.each(ALL_SESSIONS)('FR-009: a confirmed session from %o is signed in with the account', session => {
            const next = reduce(withSession(session), accountActions.sessionConfirmed({ account: ANN }));
            expect(next.session).toEqual({ status: 'signed-in', account: ANN });
        });

        it('another account confirmed (another tab signed in as Bob) replaces the account and clears forms', () => {
            const state = withSession(SESSIONS['signed-in'], { changePassword: { status: 'failed', error: WRONG } });
            const next = reduce(state, accountActions.sessionConfirmed({ account: BOB }));
            expect(next.session).toEqual({ status: 'signed-in', account: BOB });
            expect(next.changePassword).toEqual({ status: 'idle' });
        });

        it('the same account confirmed again keeps the forms', () => {
            const state = withSession(SESSIONS['signed-in'], { signOutOthers: { status: 'succeeded' } });
            expect(reduce(state, accountActions.sessionConfirmed({ account: ANN })).signOutOthers).toEqual({
                status: 'succeeded',
            });
        });

        it.each(ALL_SESSIONS)('FR-008: an absent session from %o is signed out with its reason', session => {
            const next = reduce(withSession(session), accountActions.sessionAbsent({ reason: 'session-expired' }));
            expect(next.session).toEqual({ status: 'signed-out', reason: 'session-expired' });
        });

        it('FR-010: "signed out elsewhere" applies to a tab that was signed in', () => {
            const next = reduce(
                withSession(SESSIONS['signed-in']),
                accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }),
            );
            expect(next.session).toEqual({ status: 'signed-out', reason: 'signed-out-elsewhere' });
        });

        it('FR-010: a tab that was not signed in is not told it was signed out elsewhere', () => {
            const signedOutState = withSession(SESSIONS['signed-out']);
            expect(reduce(signedOutState, accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }))).toBe(
                signedOutState,
            );
            expect(
                reduce(withSession(SESSIONS.checking), accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }))
                    .session,
            ).toEqual({ status: 'signed-out', reason: 'none' });
        });

        it('FR-010 (owner 2026-12-05: "Text about the deletion, data as is"): a deletion in another tab is news to a tab that was signed in, and only to it', () => {
            expect(
                reduce(
                    withSession(SESSIONS['signed-in']),
                    accountActions.sessionAbsent({ reason: 'deleted-elsewhere' }),
                ).session,
            ).toEqual({ status: 'signed-out', reason: 'deleted-elsewhere' });
            const signedOutState = withSession(SESSIONS['signed-out']);
            expect(reduce(signedOutState, accountActions.sessionAbsent({ reason: 'deleted-elsewhere' }))).toBe(
                signedOutState,
            );
        });

        it('a later plain "absent" keeps the reason the device was signed out for', () => {
            const state = withSession({ status: 'signed-out', reason: 'session-expired' });
            expect(reduce(state, accountActions.sessionAbsent({ reason: 'none' }))).toBe(state);
        });

        it('FR-022: a failed first check is "unavailable"', () => {
            const next = reduce(
                withSession(SESSIONS.checking),
                accountActions.sessionCheckFailed({ error: UNAVAILABLE }),
            );
            expect(next.session).toEqual({ status: 'unavailable', error: UNAVAILABLE });
        });

        it.each([SESSIONS['signed-in'], SESSIONS['signed-out'], SESSIONS.unavailable])(
            'FR-022: a failed re-check from %o keeps what is known',
            session => {
                const state = withSession(session);
                expect(reduce(state, accountActions.sessionCheckFailed({ error: UNAVAILABLE }))).toBe(state);
            },
        );

        it('a retry after "unavailable" shows progress again', () => {
            const next = reduce(withSession(SESSIONS.unavailable), accountActions.sessionCheckRequested());
            expect(next.session).toEqual({ status: 'checking' });
        });

        it('FR-025: an automatic re-check of an unavailable account is silent — it stays "unavailable"', () => {
            const state = withSession(SESSIONS.unavailable);
            expect(reduce(state, accountActions.sessionRecheckDue())).toBe(state);
        });

        it.each([SESSIONS.checking, SESSIONS['signed-in'], SESSIONS['signed-out']])(
            'a re-check from %o is silent',
            session => {
                const state = withSession(session);
                expect(reduce(state, accountActions.sessionCheckRequested())).toBe(state);
                expect(reduce(state, accountActions.sessionChangedElsewhere({ ended: null }))).toBe(state);
            },
        );

        it.each(['session-expired', 'account-deleted'] as const)(
            'sync FR-017, FR-024: a session lost as %s signs out with that reason, from any state',
            reason => {
                for (const session of ALL_SESSIONS) {
                    const next = reduce(withSession(session), accountActions.sessionLost({ reason }));
                    expect(next.session).toEqual({ status: 'signed-out', reason });
                }
            },
        );
    });

    describe('sign-in and sign-up', () => {
        const FLOWS = {
            signIn: {
                submitted: accountActions.signInSubmitted,
                succeeded: accountActions.signInSucceeded,
                failed: accountActions.signInFailed,
                cancelled: accountActions.signInCancelled,
            },
            signUp: {
                submitted: accountActions.signUpSubmitted,
                succeeded: accountActions.signUpSucceeded,
                failed: accountActions.signUpFailed,
                cancelled: accountActions.signUpCancelled,
            },
        } as const;
        const submit = (name: 'signIn' | 'signUp'): AccountState =>
            reduce(
                withSession(SESSIONS['signed-out']),
                FLOWS[name].submitted({ email: 'ann@example.com', password: 'secret', returnUrl: null }),
            );

        it.each(['signIn', 'signUp'] as const)('FR-001, FR-007: %s goes pending → succeeded and signs in', name => {
            const pending = submit(name);
            expect(pending[name]).toEqual({ status: 'pending' });
            expect(JSON.stringify(pending)).not.toContain('secret');
            const done = reduce(pending, FLOWS[name].succeeded({ account: ANN, returnUrl: null }));
            expect(done.session).toEqual({ status: 'signed-in', account: ANN });
            expect(done[name]).toEqual({ status: 'succeeded' });
        });

        it.each(['signIn', 'signUp'] as const)('FR-022: %s fails with its error, a cancel returns it to idle', name => {
            const pending = submit(name);
            const error = accountError('invalid-credentials', 'x');
            expect(reduce(pending, FLOWS[name].failed({ error }))[name]).toEqual({ status: 'failed', error });
            const cancelled = reduce(pending, FLOWS[name].cancelled());
            expect(cancelled[name]).toEqual({ status: 'idle' });
            expect(cancelled.session).toEqual(SESSIONS['signed-out']);
        });
    });

    describe('account operations', () => {
        const signedIn = withSession(SESSIONS['signed-in']);

        it('FR-010: sign-out pending → signed out by this tab; failure keeps the session', () => {
            const pending = reduce(signedIn, accountActions.signOutRequested());
            expect(pending.signOut).toEqual({ status: 'pending' });
            expect(reduce(pending, accountActions.signedOut()).session).toEqual({
                status: 'signed-out',
                reason: 'signed-out',
            });
            const failedState = reduce(pending, accountActions.signOutFailed({ error: UNAVAILABLE }));
            expect(failedState.session).toEqual(SESSIONS['signed-in']);
            expect(failedState.signOut).toEqual({ status: 'failed', error: UNAVAILABLE });
        });

        it('FR-013: sign out of other devices pending → succeeded | failed, the session stays', () => {
            const pending = reduce(signedIn, accountActions.signOutOthersRequested());
            expect(pending.signOutOthers).toEqual({ status: 'pending' });
            expect(reduce(pending, accountActions.signOutOthersSucceeded())).toEqual({
                ...signedIn,
                signOutOthers: { status: 'succeeded' },
            });
            expect(reduce(pending, accountActions.signOutOthersFailed({ error: UNAVAILABLE })).signOutOthers).toEqual({
                status: 'failed',
                error: UNAVAILABLE,
            });
        });

        it('FR-015, FR-018: a password change is pending → succeeded | failed and keeps no password', () => {
            const pending = reduce(
                signedIn,
                accountActions.passwordChangeSubmitted({ currentPassword: 'old secret', newPassword: 'new secret' }),
            );
            expect(pending.changePassword).toEqual({ status: 'pending' });
            expect(JSON.stringify(pending)).not.toContain('secret');
            expect(reduce(pending, accountActions.passwordChangeSucceeded()).changePassword).toEqual({
                status: 'succeeded',
            });
            expect(reduce(pending, accountActions.passwordChangeFailed({ error: WRONG })).changePassword).toEqual({
                status: 'failed',
                error: WRONG,
            });
        });

        it.each(['password', 'email'] as const)(
            'FR-016, sync FR-021: a deletion confirmed by %s signs this device out and says how',
            way => {
                const confirmation =
                    way === 'password'
                        ? ({ confirmation: 'password', password: 'secret' } as const)
                        : ({ confirmation: 'email', email: 'ann@example.com' } as const);
                const pending = reduce(signedIn, accountActions.deletionSubmitted({ confirmation }));
                expect(pending.deleteAccount).toEqual({ status: 'pending' });
                expect(JSON.stringify(pending)).not.toContain('secret');
                const done = reduce(pending, accountActions.accountDeleted({ way }));
                // Sync decides by the way whether the device keeps its copy (accounts FR-016).
                expect(done.session).toEqual({ status: 'signed-out', reason: 'deleted-here', way });
            },
        );

        it('FR-017: a refused deletion keeps the account', () => {
            const pending = reduce(
                signedIn,
                accountActions.deletionSubmitted({ confirmation: { confirmation: 'email', email: 'x@y.z' } }),
            );
            const error = accountError('email-mismatch', 'x');
            const next = reduce(pending, accountActions.deletionFailed({ error }));
            expect(next.session).toEqual(SESSIONS['signed-in']);
            expect(next.deleteAccount).toEqual({ status: 'failed', error });
        });

        it.each<OperationName>(['signIn', 'signUp', 'signOut', 'signOutOthers', 'changePassword', 'deleteAccount'])(
            'a reset returns a finished %s to idle and leaves a pending one alone',
            operation => {
                const failedState = withSession(SESSIONS['signed-in'], {
                    [operation]: { status: 'failed', error: WRONG },
                });
                expect(reduce(failedState, accountActions.operationReset({ operation }))[operation]).toEqual({
                    status: 'idle',
                });
                const pendingState = withSession(SESSIONS['signed-in'], { [operation]: { status: 'pending' } });
                expect(reduce(pendingState, accountActions.operationReset({ operation }))).toBe(pendingState);
            },
        );

        it('FR-010: signing out clears every form of the account that was signed in', () => {
            const state = withSession(SESSIONS['signed-in'], {
                changePassword: { status: 'failed', error: WRONG },
                signOutOthers: { status: 'succeeded' },
            });
            const next = reduce(state, accountActions.signedOut());
            expect(next.changePassword).toEqual({ status: 'idle' });
            expect(next.signOutOthers).toEqual({ status: 'idle' });
        });
    });

    it('sync FR-022: a sign-out the user chose to wait with is no longer pending; the session stays', () => {
        const signedInState = reduce(
            initialAccountState,
            accountActions.sessionConfirmed({ account: ANN_FOR_SIGN_OUT }),
        );
        const waiting = reduce(signedInState, accountActions.signOutRequested(), accountActions.signOutCancelled());
        expect(waiting.signOut).toEqual({ status: 'idle' });
        expect(waiting.session).toEqual(signedInState.session);
    });
});

const ANN_FOR_SIGN_OUT = {
    id: 'a1',
    email: 'ann@example.com',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastSignInAt: '2026-12-04T08:30:00.000Z',
};
