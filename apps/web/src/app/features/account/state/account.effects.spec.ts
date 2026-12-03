import { Router } from '@angular/router';
import { ROOT_EFFECTS_INIT } from '@ngrx/effects';
import { Action } from '@ngrx/store';
import { Observable } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { AppError, createAppError } from '../../../core/error/app-error';
import { AppLogger } from '../../../core/logging/app-logger';
import { accountError } from '../data/account-errors';
import { ACCOUNT_MESSAGES } from '../data/account-messages';
import { AccountApi } from '../data/account.api';
import { Account } from '../data/account.models';

import { accountActions } from './account.actions';
import { accountEffects, SIGN_IN_TO_ACCOUNT } from './account.effects';

const ANN: Account = {
    id: 'a1',
    email: 'ann@example.com',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastSignInAt: '2026-12-04T08:30:00.000Z',
};
const apiError = (status: number, apiCode?: string): AppError =>
    createAppError(
        status === 0 ? 'network.offline' : status >= 500 || status === 429 ? 'network.unavailable' : 'request.rejected',
        {
            status,
            ...(apiCode ? { api: { apiCode, fieldIssues: [] } } : {}),
        },
    );
const logger = (): AppLogger => ({ warn: vi.fn(), error: vi.fn() });

type ApiStub = Partial<Record<keyof AccountApi, unknown>>;
const stubApi = (methods: ApiStub): AccountApi => methods as unknown as AccountApi;

describe('account effects', () => {
    let scheduler: TestScheduler;

    beforeEach(() => {
        scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
    });

    describe('checkSession', () => {
        const run = (
            trigger: Action,
            answer: (cold: TestScheduler['createColdObservable']) => Observable<unknown>,
            expected: Action,
        ): void => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({ me: vi.fn(() => answer(cold)) });
                const actions$ = hot('a', { a: trigger });
                expectObservable(accountEffects.checkSession(actions$, api, logger())).toBe('--r', { r: expected });
            });
        };
        const init: Action = { type: ROOT_EFFECTS_INIT };

        it('FR-008, FR-009: at start-up a 200 confirms the session', () => {
            run(init, cold => cold('--a|', { a: ANN }), accountActions.sessionConfirmed({ account: ANN }));
        });

        it.each([
            ['auth.not-signed-in', 'none'],
            ['auth.session-expired', 'session-expired'],
            ['auth.account-deleted', 'account-deleted'],
        ] as const)('FR-008: at start-up a 401 %s is signed out (%s)', (code, reason) => {
            run(init, cold => cold('--#', {}, apiError(401, code)), accountActions.sessionAbsent({ reason }));
        });

        it.each([
            ['no answer', apiError(0)],
            ['a 503', apiError(503)],
            ['a bad body', createAppError('response.invalid')],
        ])('FR-022, US 2 #4: %s makes the session check fail as unavailable or unknown', (_name, error) => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({ me: vi.fn(() => cold('--#', {}, error)) });
                const actions$ = hot('a', { a: init });
                expectObservable(accountEffects.checkSession(actions$, api, logger())).toBe('--r', {
                    r: accountActions.sessionCheckFailed({
                        error: accountError(
                            error.code === 'response.invalid' ? 'unknown' : 'unavailable',
                            error.code === 'response.invalid' ? ACCOUNT_MESSAGES.unknown : ACCOUNT_MESSAGES.unavailable,
                        ),
                    }),
                });
            });
        });

        it('FR-010: after another tab changed the session, a 401 not-signed-in reads "signed out elsewhere"', () => {
            run(
                accountActions.sessionChangedElsewhere(),
                cold => cold('--#', {}, apiError(401, 'auth.not-signed-in')),
                accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }),
            );
        });

        it('FR-010: another tab signing in as someone else is confirmed by the server, not by the message', () => {
            run(
                accountActions.sessionChangedElsewhere(),
                cold => cold('--a|', { a: ANN }),
                accountActions.sessionConfirmed({ account: ANN }),
            );
        });

        it('a newer check abandons the older one (switchMap)', () => {
            scheduler.run(({ hot, cold, expectObservable, expectSubscriptions }) => {
                const first = cold('----a|', { a: ANN });
                const second = cold('--a|', { a: ANN });
                const me = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
                const actions$ = hot('a-b', {
                    a: { type: ROOT_EFFECTS_INIT },
                    b: accountActions.sessionCheckRequested(),
                });
                expectObservable(accountEffects.checkSession(actions$, stubApi({ me }), logger())).toBe('----r', {
                    r: accountActions.sessionConfirmed({ account: ANN }),
                });
                expectSubscriptions(first.subscriptions).toBe('^-!');
            });
        });
    });

    describe('sign-in and sign-up', () => {
        const submitted = accountActions.signInSubmitted({
            email: 'ann@example.com',
            password: 'secret',
            returnUrl: '/account',
        });

        it('FR-007: a 201 confirmed by /accounts/me signs in and carries the returnUrl', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({
                    signIn: vi.fn(() => cold('-a|', { a: ANN })),
                    me: vi.fn(() => cold('-a|', { a: ANN })),
                });
                const actions$ = hot('s', { s: submitted });
                expectObservable(accountEffects.signIn(actions$, api, logger())).toBe('--r', {
                    r: accountActions.signInSucceeded({ account: ANN, returnUrl: '/account' }),
                });
                scheduler.flush();
                expect(api.signIn).toHaveBeenCalledWith({ email: 'ann@example.com', password: 'secret' });
            });
        });

        it('edge case, cookies blocked: a 201 followed by a 401 on /accounts/me fails with a message to allow cookies', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({
                    signIn: vi.fn(() => cold('-a|', { a: ANN })),
                    me: vi.fn(() => cold('-#', {}, apiError(401, 'auth.not-signed-in'))),
                });
                const actions$ = hot('s', { s: submitted });
                expectObservable(accountEffects.signIn(actions$, api, logger())).toBe('--r', {
                    r: accountActions.signInFailed({
                        error: accountError('cookies-blocked', ACCOUNT_MESSAGES.cookiesBlocked),
                    }),
                });
            });
        });

        it('a failed confirmation for another reason keeps the sign-in answer and logs it', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const log = logger();
                const api = stubApi({
                    signIn: vi.fn(() => cold('-a|', { a: ANN })),
                    me: vi.fn(() => cold('-#', {}, apiError(503))),
                });
                const actions$ = hot('s', { s: submitted });
                expectObservable(accountEffects.signIn(actions$, api, log)).toBe('--r', {
                    r: accountActions.signInSucceeded({ account: ANN, returnUrl: '/account' }),
                });
                scheduler.flush();
                expect(log.warn).toHaveBeenCalled();
            });
        });

        it('FR-012: wrong credentials fail with the one generic reason', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({ signIn: vi.fn(() => cold('-#', {}, apiError(401, 'auth.invalid-credentials'))) });
                const actions$ = hot('s', { s: submitted });
                expectObservable(accountEffects.signIn(actions$, api, logger())).toBe('-r', {
                    r: accountActions.signInFailed({
                        error: accountError('invalid-credentials', ACCOUNT_MESSAGES.invalidCredentials),
                    }),
                });
            });
        });

        it('edge case: a double submit is ignored while the first is in flight', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const signIn = vi.fn(() => cold('---a|', { a: ANN }));
                const api = stubApi({ signIn, me: vi.fn(() => cold('a|', { a: ANN })) });
                const actions$ = hot('s-s', { s: submitted });
                expectObservable(accountEffects.signIn(actions$, api, logger())).toBe('---r', {
                    r: accountActions.signInSucceeded({ account: ANN, returnUrl: '/account' }),
                });
                scheduler.flush();
                expect(signIn).toHaveBeenCalledTimes(1);
            });
        });

        it('edge case, slow service: Cancel aborts the request and nothing is dispatched for it', () => {
            scheduler.run(({ hot, cold, expectObservable, expectSubscriptions }) => {
                const request = cold('-----a|', { a: ANN });
                const api = stubApi({ signUp: vi.fn(() => request) });
                const actions$ = hot('s-c', {
                    s: accountActions.signUpSubmitted({
                        email: 'ann@example.com',
                        password: 'a long secret',
                        returnUrl: null,
                    }),
                    c: accountActions.signUpCancelled(),
                });
                expectObservable(accountEffects.signUp(actions$, api, logger())).toBe('');
                expectSubscriptions(request.subscriptions).toBe('^-!');
            });
        });

        it('edge case, slow service: a cancel is followed by a session re-check', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a-b', {
                    a: accountActions.signInCancelled(),
                    b: accountActions.signUpCancelled(),
                });
                expectObservable(accountEffects.recheckAfterCancel(actions$)).toBe('a-a', {
                    a: accountActions.sessionCheckRequested(),
                });
            });
        });

        it('FR-001, FR-004: sign-up posts and a refusal maps to the generic reason', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({ signUp: vi.fn(() => cold('-#', {}, apiError(409, 'auth.sign-up-refused'))) });
                const actions$ = hot('s', {
                    s: accountActions.signUpSubmitted({
                        email: 'ann@example.com',
                        password: 'a long secret',
                        returnUrl: null,
                    }),
                });
                expectObservable(accountEffects.signUp(actions$, api, logger())).toBe('-r', {
                    r: accountActions.signUpFailed({
                        error: accountError('sign-up-refused', ACCOUNT_MESSAGES.signUpRefused),
                    }),
                });
            });
        });
    });

    describe('account operations', () => {
        it('FR-010: sign-out → signedOut; a failure says this device is still signed in', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const signOut = vi
                    .fn()
                    .mockReturnValueOnce(cold('-x|', { x: undefined }))
                    .mockReturnValueOnce(cold('-#', {}, apiError(0)));
                const actions$ = hot('a---b', {
                    a: accountActions.signOutRequested(),
                    b: accountActions.signOutRequested(),
                });
                expectObservable(accountEffects.signOut(actions$, stubApi({ signOut }), logger())).toBe('-a---b', {
                    a: accountActions.signedOut(),
                    b: accountActions.signOutFailed({
                        error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable),
                    }),
                });
            });
        });

        it('FR-013: sign out of other devices succeeds or fails', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const signOutOthers = vi
                    .fn()
                    .mockReturnValueOnce(cold('-x|', { x: undefined }))
                    .mockReturnValueOnce(cold('-#', {}, apiError(503)));
                const actions$ = hot('a---b', {
                    a: accountActions.signOutOthersRequested(),
                    b: accountActions.signOutOthersRequested(),
                });
                expectObservable(accountEffects.signOutOthers(actions$, stubApi({ signOutOthers }), logger())).toBe(
                    '-a---b',
                    {
                        a: accountActions.signOutOthersSucceeded(),
                        b: accountActions.signOutOthersFailed({
                            error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable),
                        }),
                    },
                );
            });
        });

        it('FR-015: a password change succeeds, or fails on a wrong current password', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const changePassword = vi
                    .fn()
                    .mockReturnValueOnce(cold('-x|', { x: undefined }))
                    .mockReturnValueOnce(cold('-#', {}, apiError(403, 'auth.wrong-password')));
                const submitted = accountActions.passwordChangeSubmitted({
                    currentPassword: 'old',
                    newPassword: 'new password',
                });
                const actions$ = hot('a---a', { a: submitted });
                expectObservable(accountEffects.changePassword(actions$, stubApi({ changePassword }), logger())).toBe(
                    '-a---b',
                    {
                        a: accountActions.passwordChangeSucceeded(),
                        b: accountActions.passwordChangeFailed({
                            error: accountError('wrong-password', ACCOUNT_MESSAGES.wrongPassword),
                        }),
                    },
                );
                scheduler.flush();
                expect(changePassword).toHaveBeenCalledWith({ currentPassword: 'old', newPassword: 'new password' });
            });
        });

        it('FR-016, FR-017: a deletion reports the way it was confirmed; a mismatch fails', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const deleteAccount = vi
                    .fn()
                    .mockReturnValueOnce(cold('-x|', { x: undefined }))
                    .mockReturnValueOnce(cold('-#', {}, apiError(403, 'auth.email-mismatch')));
                const actions$ = hot('a---b', {
                    a: accountActions.deletionSubmitted({
                        confirmation: { confirmation: 'email', email: 'ann@example.com' },
                    }),
                    b: accountActions.deletionSubmitted({
                        confirmation: { confirmation: 'email', email: 'bob@example.com' },
                    }),
                });
                expectObservable(accountEffects.deleteAccount(actions$, stubApi({ deleteAccount }), logger())).toBe(
                    '-a---b',
                    {
                        a: accountActions.accountDeleted({ way: 'email' }),
                        b: accountActions.deletionFailed({
                            error: accountError('email-mismatch', ACCOUNT_MESSAGES.emailMismatch),
                        }),
                    },
                );
            });
        });
    });

    describe('navigation', () => {
        const router = (url = '/search'): Router =>
            ({ url, navigateByUrl: vi.fn(() => Promise.resolve(true)) }) as unknown as Router;

        it.each([
            ['/account', '/account'],
            ['//evil.example', '/search'],
            [null, '/search'],
        ])('FR-007, open redirect: after sign-in returnUrl %s → %s', (returnUrl, target) => {
            scheduler.run(({ hot, expectObservable }) => {
                const nav = router();
                const actions$ = hot('a', { a: accountActions.signInSucceeded({ account: ANN, returnUrl }) });
                expectObservable(accountEffects.navigate(actions$, nav)).toBe('a', {
                    a: accountActions.signInSucceeded({ account: ANN, returnUrl }),
                });
                scheduler.flush();
                expect(nav.navigateByUrl).toHaveBeenCalledWith(target);
            });
        });

        it('FR-010, FR-016: sign-out and deletion go to the search', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const nav = router('/account');
                const actions$ = hot('ab', {
                    a: accountActions.signedOut(),
                    b: accountActions.accountDeleted({ way: 'password' }),
                });
                expectObservable(accountEffects.navigate(actions$, nav)).toBe('ab', {
                    a: accountActions.signedOut(),
                    b: accountActions.accountDeleted({ way: 'password' }),
                });
                scheduler.flush();
                expect(nav.navigateByUrl).toHaveBeenNthCalledWith(1, '/search');
                expect(nav.navigateByUrl).toHaveBeenNthCalledWith(2, '/search');
            });
        });

        it('edge case, expired while a form is open: the account page sends the user to sign in and back', () => {
            scheduler.run(({ hot }) => {
                const nav = router('/account');
                const actions$ = hot('a', { a: accountActions.sessionLost({ reason: 'session-expired' }) });
                accountEffects.leaveAccountPage(actions$, nav).subscribe();
                scheduler.flush();
                expect(nav.navigateByUrl).toHaveBeenCalledWith(SIGN_IN_TO_ACCOUNT);
            });
        });

        it('a session lost on another page, or a plain start-up "absent", does not navigate', () => {
            scheduler.run(({ hot }) => {
                const onSearch = router('/search?q=moon');
                accountEffects
                    .leaveAccountPage(
                        hot('a', { a: accountActions.sessionLost({ reason: 'account-deleted' }) }),
                        onSearch,
                    )
                    .subscribe();
                const onAccount = router('/account');
                accountEffects
                    .leaveAccountPage(hot('a', { a: accountActions.sessionAbsent({ reason: 'none' }) }), onAccount)
                    .subscribe();
                scheduler.flush();
                expect(onSearch.navigateByUrl).not.toHaveBeenCalled();
                expect(onAccount.navigateByUrl).not.toHaveBeenCalled();
            });
        });
    });
});
