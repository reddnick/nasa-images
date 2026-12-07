import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { ROOT_EFFECTS_INIT } from '@ngrx/effects';
import { Action, Store } from '@ngrx/store';
import { Observable, of } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { SessionEvents } from '../../../core/auth/session-events';
import { SignOutChecks } from '../../../core/auth/sign-out-checks';
import { AppError, createAppError } from '../../../core/error/app-error';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { accountError } from '../data/account-errors';
import { ACCOUNT_MESSAGES } from '../data/account-messages';
import { AccountApi } from '../data/account.api';
import { Account } from '../data/account.models';
import { PendingSignOut } from '../data/pending-sign-out';

import { AccountNotices } from './account-notices';
import { accountActions } from './account.actions';
import { accountEffects, SESSION_CHANGED_KEY, SIGN_IN_TO_ACCOUNT } from './account.effects';
import { Session } from './account.reducer';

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
const ONLINE = (): boolean => true;
const OFFLINE = (): boolean => false;
/** PWA FR-024: no server sign-out is owed. */
const NOTHING_OWED: Pick<PendingSignOut, 'isOwed' | 'mark' | 'settle'> = {
    isOwed: () => false,
    mark: vi.fn(),
    settle: vi.fn(),
};
const owed = (): Pick<PendingSignOut, 'isOwed' | 'mark' | 'settle'> => {
    let isOwed = true;
    return { isOwed: () => isOwed, mark: vi.fn(() => (isOwed = true)), settle: vi.fn(() => (isOwed = false)) };
};
/** Nothing registered asks anything: every sign-out goes ahead. */
const AGREED: Pick<SignOutChecks, 'confirm'> = { confirm: () => of(true) };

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
                expectObservable(accountEffects.checkSession(actions$, api, logger(), NOTHING_OWED)).toBe('--r', {
                    r: expected,
                });
            });
        };
        const init: Action = { type: ROOT_EFFECTS_INIT };

        it('FR-008, FR-009: at start-up a 200 confirms the session', () => {
            run(init, cold => cold('--a|', { a: ANN }), accountActions.sessionConfirmed({ account: ANN }));
        });

        it('FR-025: an automatic re-check asks the server like any other check', () => {
            run(
                accountActions.sessionRecheckDue(),
                cold => cold('--a|', { a: ANN }),
                accountActions.sessionConfirmed({ account: ANN }),
            );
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
                expectObservable(accountEffects.checkSession(actions$, api, logger(), NOTHING_OWED)).toBe('--r', {
                    r: accountActions.sessionCheckFailed({
                        error: accountError(
                            error.code === 'response.invalid' ? 'unknown' : 'unavailable',
                            error.code === 'response.invalid' ? ACCOUNT_MESSAGES.unknown : ACCOUNT_MESSAGES.unavailable,
                        ),
                    }),
                });
            });
        });

        it('FR-010: after another tab signed out, a 401 not-signed-in reads "signed out elsewhere"', () => {
            run(
                accountActions.sessionChangedElsewhere({ ended: null }),
                cold => cold('--#', {}, apiError(401, 'auth.not-signed-in')),
                accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }),
            );
        });

        it.each([
            ['session-expired', 'session-expired'],
            ['account-deleted', 'account-deleted'],
            ['deleted-here', 'deleted-elsewhere'],
        ] as const)(
            'FR-010 (changed 2026-12-05), sync QA re-test 2 BUG 1: after another tab found the session %s, a 401 not-signed-in reads as that tab read it (%s), not "signed out elsewhere"',
            (ended, reason) => {
                run(
                    accountActions.sessionChangedElsewhere({ ended }),
                    cold => cold('--#', {}, apiError(401, 'auth.not-signed-in')),
                    accountActions.sessionAbsent({ reason }),
                );
            },
        );

        it('FR-010: another tab signing in as someone else is confirmed by the server, not by the message', () => {
            run(
                accountActions.sessionChangedElsewhere({ ended: 'session-expired' }),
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
                expectObservable(accountEffects.checkSession(actions$, stubApi({ me }), logger(), NOTHING_OWED)).toBe(
                    '----r',
                    {
                        r: accountActions.sessionConfirmed({ account: ANN }),
                    },
                );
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
                expectObservable(accountEffects.signIn(actions$, api, logger(), ONLINE, NOTHING_OWED)).toBe('--r', {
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
                expectObservable(accountEffects.signIn(actions$, api, logger(), ONLINE, NOTHING_OWED)).toBe('--r', {
                    r: accountActions.signInFailed({
                        error: accountError('cookies-blocked', ACCOUNT_MESSAGES.cookiesBlocked),
                    }),
                });
            });
        });

        it('edge case, cookies blocked (changed 2026-12-04): a created account whose session is refused says it was created', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({
                    signUp: vi.fn(() => cold('-a|', { a: ANN })),
                    me: vi.fn(() => cold('-#', {}, apiError(401, 'auth.not-signed-in'))),
                });
                const actions$ = hot('s', {
                    s: accountActions.signUpSubmitted({
                        email: 'ann@example.com',
                        password: 'a long secret',
                        returnUrl: null,
                    }),
                });
                expectObservable(accountEffects.signUp(actions$, api, logger(), ONLINE, NOTHING_OWED)).toBe('--r', {
                    r: accountActions.signUpFailed({
                        error: accountError('cookies-blocked', ACCOUNT_MESSAGES.createdCookiesBlocked),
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
                expectObservable(accountEffects.signIn(actions$, api, log, ONLINE, NOTHING_OWED)).toBe('--r', {
                    r: accountActions.signInSucceeded({ account: ANN, returnUrl: '/account' }),
                });
                scheduler.flush();
                expect(log.warn).toHaveBeenCalledWith(
                    'Sign-in confirmation failed; trusting the sign-in answer',
                    expect.objectContaining({
                        status: 503,
                        error: expect.objectContaining({ kind: 'AppError', code: 'network.unavailable', status: 503 }),
                    }),
                );
            });
        });

        it('FR-012: wrong credentials fail with the one generic reason', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = stubApi({ signIn: vi.fn(() => cold('-#', {}, apiError(401, 'auth.invalid-credentials'))) });
                const actions$ = hot('s', { s: submitted });
                expectObservable(accountEffects.signIn(actions$, api, logger(), ONLINE, NOTHING_OWED)).toBe('-r', {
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
                expectObservable(accountEffects.signIn(actions$, api, logger(), ONLINE, NOTHING_OWED)).toBe('---r', {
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
                expectObservable(accountEffects.signUp(actions$, api, logger(), ONLINE, NOTHING_OWED)).toBe('');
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
                expectObservable(accountEffects.signUp(actions$, api, logger(), ONLINE, NOTHING_OWED)).toBe('-r', {
                    r: accountActions.signUpFailed({
                        error: accountError('sign-up-refused', ACCOUNT_MESSAGES.signUpRefused),
                    }),
                });
            });
        });
    });

    describe('a failed re-check (review finding 1)', () => {
        it('edge case, slow service: a cancel whose re-check fails reports the failure and logs it', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const log = logger();
                const api = stubApi({ me: vi.fn(() => cold('-#', {}, apiError(0))) });
                const actions$ = hot('c', { c: accountActions.signInCancelled() });
                const rechecks = accountEffects.recheckAfterCancel(actions$);
                expectObservable(accountEffects.checkSession(rechecks, api, log, NOTHING_OWED)).toBe('-f', {
                    f: accountActions.sessionCheckFailed({
                        error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable),
                    }),
                });
                scheduler.flush();
                expect(log.warn).toHaveBeenCalledWith(
                    'Account session check failed',
                    expect.objectContaining({ reason: 'unavailable' }),
                );
            });
        });

        it.each<Session>([
            { status: 'signed-in', account: ANN },
            { status: 'signed-out', reason: 'none' },
        ])('a re-check that fails while the session is known (%o) says its status may be out of date', session => {
            scheduler.run(({ hot }) => {
                const notices = { show: vi.fn() } as unknown as AccountNotices;
                const store = { select: () => of(session) } as unknown as Store;
                const failed = accountActions.sessionCheckFailed({ error: accountError('unavailable', 'x') });
                accountEffects.reportRefreshFailure(hot('a', { a: failed }), store, notices).subscribe();
                scheduler.flush();
                expect(notices.show).toHaveBeenCalledWith(ACCOUNT_MESSAGES.refreshFailed);
            });
        });

        it('the first check failing is not a notice: the header already says "unavailable"', () => {
            scheduler.run(({ hot }) => {
                const notices = { show: vi.fn() } as unknown as AccountNotices;
                const error = accountError('unavailable', 'x');
                const store = { select: () => of<Session>({ status: 'unavailable', error }) } as unknown as Store;
                accountEffects
                    .reportRefreshFailure(hot('a', { a: accountActions.sessionCheckFailed({ error }) }), store, notices)
                    .subscribe();
                scheduler.flush();
                expect(notices.show).not.toHaveBeenCalled();
            });
        });
    });

    describe('logging (review finding 2)', () => {
        it('FR-018: every failed account operation is logged with its reason and a safe cause, never the password', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const log = logger();
                const cause = new HttpErrorResponse({
                    status: 401,
                    url: '/api/v1/sessions',
                    error: { error: { code: 'auth.invalid-credentials', message: 'x' } },
                });
                const error = createAppError('request.rejected', {
                    status: 401,
                    cause,
                    api: { apiCode: 'auth.invalid-credentials', fieldIssues: [] },
                });
                const api = stubApi({ signIn: vi.fn(() => cold('-#', {}, error)) });
                const actions$ = hot('s', {
                    s: accountActions.signInSubmitted({
                        email: 'ann@example.com',
                        password: 'secret',
                        returnUrl: null,
                    }),
                });
                expectObservable(accountEffects.signIn(actions$, api, log, ONLINE, NOTHING_OWED)).toBe('-r', {
                    r: accountActions.signInFailed({
                        error: accountError('invalid-credentials', ACCOUNT_MESSAGES.invalidCredentials),
                    }),
                });
                scheduler.flush();
                expect(log.warn).toHaveBeenCalledWith(
                    'Account sign-in failed',
                    expect.objectContaining({
                        reason: 'invalid-credentials',
                        error: expect.objectContaining({
                            kind: 'AppError',
                            cause: expect.objectContaining({ kind: 'HttpErrorResponse', path: '/api/v1/sessions' }),
                        }),
                    }),
                );
                expect(JSON.stringify(vi.mocked(log.warn).mock.calls)).not.toMatch(/secret|ann@example\.com/);
            });
        });

        it('a failed sign-out and a failed sign-out of others are logged too', () => {
            scheduler.run(({ hot, cold }) => {
                const log = logger();
                const failing = vi.fn(() => cold('-#', {}, apiError(503)));
                const api = stubApi({ signOut: failing, signOutOthers: failing });
                accountEffects
                    .signOut(hot('a', { a: accountActions.signOutRequested() }), api, log, AGREED, ONLINE, NOTHING_OWED)
                    .subscribe();
                accountEffects
                    .signOutOthers(hot('a', { a: accountActions.signOutOthersRequested() }), api, log)
                    .subscribe();
                scheduler.flush();
                expect(log.warn).toHaveBeenCalledWith(
                    'Account sign-out failed',
                    expect.objectContaining({ reason: 'unavailable' }),
                );
                expect(log.warn).toHaveBeenCalledWith(
                    'Account sign-out of others failed',
                    expect.objectContaining({ reason: 'unavailable' }),
                );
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
                expectObservable(
                    accountEffects.signOut(actions$, stubApi({ signOut }), logger(), AGREED, ONLINE, NOTHING_OWED),
                ).toBe('-a---b', {
                    a: accountActions.signedOut(),
                    b: accountActions.signOutFailed({
                        error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable),
                    }),
                });
            });
        });

        it('sync FR-022: the sign-out checks are asked before the request; a refusal cancels it and calls nothing', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const signOut = vi.fn(() => cold('-x|', { x: undefined }));
                const answers = [cold('--n|', { n: false }), cold('--y|', { y: true })];
                const checks: Pick<SignOutChecks, 'confirm'> = { confirm: () => answers.shift() ?? of(true) };
                const actions$ = hot('a-----b', {
                    a: accountActions.signOutRequested(),
                    b: accountActions.signOutRequested(),
                });
                expectObservable(
                    accountEffects.signOut(actions$, stubApi({ signOut }), logger(), checks, ONLINE, NOTHING_OWED),
                ).toBe('--c------s', { c: accountActions.signOutCancelled(), s: accountActions.signedOut() });
                scheduler.flush();
                expect(signOut).toHaveBeenCalledTimes(1);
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
                expectObservable(accountEffects.navigate(actions$, nav, logger())).toBe('a', { a: target });
                scheduler.flush();
                expect(nav.navigateByUrl).toHaveBeenCalledWith(target);
            });
        });

        it.each(['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
            'open redirect (review finding 8): after sign-up returnUrl %s → /search',
            returnUrl => {
                scheduler.run(({ hot }) => {
                    const nav = router();
                    const actions$ = hot('a', { a: accountActions.signUpSucceeded({ account: ANN, returnUrl }) });
                    accountEffects.navigate(actions$, nav, logger()).subscribe();
                    scheduler.flush();
                    expect(nav.navigateByUrl).toHaveBeenCalledWith('/search');
                });
            },
        );

        it('FR-010, FR-016: sign-out and deletion go to the search', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const nav = router('/account');
                const actions$ = hot('ab', {
                    a: accountActions.signedOut(),
                    b: accountActions.accountDeleted({ way: 'password' }),
                });
                expectObservable(accountEffects.navigate(actions$, nav, logger())).toBe('ab', {
                    a: '/search',
                    b: '/search',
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
                accountEffects.leaveAccountPage(actions$, nav, logger()).subscribe();
                scheduler.flush();
                expect(nav.navigateByUrl).toHaveBeenCalledWith(SIGN_IN_TO_ACCOUNT);
            });
        });

        it('a navigation that fails is logged, not lost (review finding 7)', async () => {
            const log = logger();
            const nav = { url: '/account', navigateByUrl: vi.fn(() => Promise.reject(new Error('blocked'))) };
            const failing = nav as unknown as Router;
            const actions = (action: Action): Observable<Action> => of(action);
            accountEffects.navigate(actions(accountActions.signedOut()), failing, log).subscribe();
            accountEffects
                .leaveAccountPage(actions(accountActions.sessionLost({ reason: 'session-expired' })), failing, log)
                .subscribe();
            await Promise.resolve();
            await Promise.resolve();
            expect(log.error).toHaveBeenCalledWith(
                'Account navigation failed',
                expect.objectContaining({ target: '/search', error: { kind: 'Error' } }),
            );
            expect(log.error).toHaveBeenCalledWith(
                'Account navigation failed',
                expect.objectContaining({ target: SIGN_IN_TO_ACCOUNT }),
            );
        });

        it('a session lost on another page, or a plain start-up "absent", does not navigate', () => {
            scheduler.run(({ hot }) => {
                const onSearch = router('/search?q=moon');
                accountEffects
                    .leaveAccountPage(
                        hot('a', { a: accountActions.sessionLost({ reason: 'account-deleted' }) }),
                        onSearch,
                        logger(),
                    )
                    .subscribe();
                const onAccount = router('/account');
                accountEffects
                    .leaveAccountPage(
                        hot('a', { a: accountActions.sessionAbsent({ reason: 'none' }) }),
                        onAccount,
                        logger(),
                    )
                    .subscribe();
                scheduler.flush();
                expect(onSearch.navigateByUrl).not.toHaveBeenCalled();
                expect(onAccount.navigateByUrl).not.toHaveBeenCalled();
            });
        });
    });

    describe('across tabs and notices', () => {
        it.each([
            ['sign-in', accountActions.signInSucceeded({ account: ANN, returnUrl: null })],
            ['sign-up', accountActions.signUpSucceeded({ account: ANN, returnUrl: null })],
            ['sign-out', accountActions.signedOut()],
        ])('FR-010: %s in this tab is broadcast to the others as a timestamp, nothing else', (_name, action) => {
            scheduler.run(({ hot }) => {
                const storage = { set: vi.fn(() => true) } as unknown as BrowserStorage;
                accountEffects.broadcast(hot('a', { a: action }), storage, () => 1234).subscribe();
                scheduler.flush();
                expect(storage.set).toHaveBeenCalledWith(SESSION_CHANGED_KEY, '1234');
            });
        });

        it('FR-010 (changed 2026-12-05): a session lost in this tab is broadcast with why it ended, so the others say the same', () => {
            scheduler.run(({ hot }) => {
                const storage = { set: vi.fn(() => true) } as unknown as BrowserStorage;
                accountEffects
                    .broadcast(
                        hot('a', { a: accountActions.sessionLost({ reason: 'session-expired' }) }),
                        storage,
                        () => 1234,
                    )
                    .subscribe();
                scheduler.flush();
                expect(storage.set).toHaveBeenCalledWith(SESSION_CHANGED_KEY, '{"at":1234,"ended":"session-expired"}');
            });
        });

        it.each(['password', 'email'] as const)(
            'FR-010, FR-016 (owner 2026-12-05: "Text about the deletion, data as is"): a deletion here by %s is broadcast as one, so the others say what this tab says',
            way => {
                scheduler.run(({ hot }) => {
                    const storage = { set: vi.fn(() => true) } as unknown as BrowserStorage;
                    accountEffects
                        .broadcast(hot('a', { a: accountActions.accountDeleted({ way }) }), storage, () => 1234)
                        .subscribe();
                    scheduler.flush();
                    expect(storage.set).toHaveBeenCalledWith(SESSION_CHANGED_KEY, '{"at":1234,"ended":"deleted-here"}');
                });
            },
        );

        it('FR-010: a re-check result is not broadcast again, so two tabs never ping-pong', () => {
            scheduler.run(({ hot }) => {
                const storage = { set: vi.fn(() => true) } as unknown as BrowserStorage;
                const actions$ = hot('ab', {
                    a: accountActions.sessionConfirmed({ account: ANN }),
                    b: accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }),
                });
                accountEffects.broadcast(actions$, storage, () => 1).subscribe();
                scheduler.flush();
                expect(storage.set).not.toHaveBeenCalled();
            });
        });

        it("FR-010: another tab's change makes this tab ask the server, with why the session ended when the other tab said so", () => {
            scheduler.run(({ hot, expectObservable }) => {
                const changes = vi.fn(() =>
                    hot('--x-y-z-w', { x: 'written', y: 'written', z: 'written', w: 'removed' }),
                );
                const values = ['1234', '{"at":1235,"ended":"deleted-here"}', '{"at":1236,"ended":"x"}', null];
                const get = vi.fn(() => values.shift() ?? null);
                const storage = { changes, get } as unknown as BrowserStorage;
                expectObservable(accountEffects.listenOtherTabs(storage)).toBe('--a-b-c-d', {
                    a: accountActions.sessionChangedElsewhere({ ended: null }),
                    b: accountActions.sessionChangedElsewhere({ ended: 'deleted-here' }),
                    c: accountActions.sessionChangedElsewhere({ ended: null }),
                    d: accountActions.sessionChangedElsewhere({ ended: null }),
                });
                expect(changes).toHaveBeenCalledWith(SESSION_CHANGED_KEY);
            });
        });

        it("FR-010 (changed 2026-12-05, owner: «Your session ended. Sign in again.»): an ended or expired session is said in the owner's words", () => {
            expect(ACCOUNT_MESSAGES.sessionExpired).toBe('Your session ended. Sign in again.');
            expect(ACCOUNT_MESSAGES.signedOutElsewhere).toBe('You were signed out in another tab.');
        });

        it('sync FR-017, FR-024: a loss reported by core becomes sessionLost', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const events = {
                    lost$: hot('-a-d', { a: 'session-expired', d: 'account-deleted' }),
                } as unknown as SessionEvents;
                expectObservable(accountEffects.reportSessionLoss(events)).toBe('-a-d', {
                    a: accountActions.sessionLost({ reason: 'session-expired' }),
                    d: accountActions.sessionLost({ reason: 'account-deleted' }),
                });
            });
        });

        it.each([
            ['sign-out', accountActions.signedOut(), ACCOUNT_MESSAGES.signedOut],
            [
                'a failed sign-out',
                accountActions.signOutFailed({ error: accountError('unavailable', 'x') }),
                ACCOUNT_MESSAGES.signOutFailed,
            ],
            [
                'an expired session',
                accountActions.sessionLost({ reason: 'session-expired' }),
                ACCOUNT_MESSAGES.sessionExpired,
            ],
            [
                'a deleted account',
                accountActions.sessionLost({ reason: 'account-deleted' }),
                ACCOUNT_MESSAGES.accountDeleted,
            ],
            [
                'an expired session at start-up',
                accountActions.sessionAbsent({ reason: 'session-expired' }),
                ACCOUNT_MESSAGES.sessionExpired,
            ],
            [
                'another tab signing out',
                accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }),
                ACCOUNT_MESSAGES.signedOutElsewhere,
            ],
            ['deletion here', accountActions.accountDeleted({ way: 'email' }), ACCOUNT_MESSAGES.deletedHere],
            [
                'a deletion in another tab (owner 2026-12-05: "Text about the deletion, data as is")',
                accountActions.sessionAbsent({ reason: 'deleted-elsewhere' }),
                ACCOUNT_MESSAGES.deletedHere,
            ],
        ])('FR-010, sync FR-017/FR-024: %s is told in a polite snack bar', (_name, action, message) => {
            scheduler.run(({ hot }) => {
                const notices = { show: vi.fn() } as unknown as AccountNotices;
                accountEffects.notify(hot('a', { a: action }), notices).subscribe();
                scheduler.flush();
                expect(notices.show).toHaveBeenCalledWith(message);
            });
        });

        it('a plain "not signed in" at start-up is not a notice', () => {
            scheduler.run(({ hot }) => {
                const notices = { show: vi.fn() } as unknown as AccountNotices;
                accountEffects
                    .notify(hot('a', { a: accountActions.sessionAbsent({ reason: 'none' }) }), notices)
                    .subscribe();
                scheduler.flush();
                expect(notices.show).not.toHaveBeenCalled();
            });
        });
    });

    describe('PWA: signing out offline (FR-024)', () => {
        it('FR-024: offline, a confirmed sign-out completes on the device at once, with no request, and the server sign-out is owed', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const signOut = vi.fn();
                const pending = { ...NOTHING_OWED, mark: vi.fn(() => true) };
                const actions$ = hot('a', { a: accountActions.signOutRequested() });
                expectObservable(
                    accountEffects.signOut(actions$, stubApi({ signOut }), logger(), AGREED, OFFLINE, pending),
                ).toBe('a', { a: accountActions.signedOut() });
                scheduler.flush();
                expect(signOut).not.toHaveBeenCalled();
                expect(pending.mark).toHaveBeenCalledTimes(1);
            });
        });

        it('FR-024, sync FR-022: offline too, the warning about changes not sent comes first; a refusal cancels', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const pending = { ...NOTHING_OWED, mark: vi.fn() };
                const actions$ = hot('a', { a: accountActions.signOutRequested() });
                const refused: Pick<SignOutChecks, 'confirm'> = { confirm: () => of(false) };
                expectObservable(
                    accountEffects.signOut(actions$, stubApi({}), logger(), refused, OFFLINE, pending),
                ).toBe('c', { c: accountActions.signOutCancelled() });
                scheduler.flush();
                expect(pending.mark).not.toHaveBeenCalled();
            });
        });

        it('FR-024: an owed sign-out is sent when the app starts online and whenever the connection returns; 204 or 401 settles it', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const pending = owed();
                const signOutOwed = vi
                    .fn()
                    .mockReturnValueOnce(cold('-#', {}, apiError(0)))
                    .mockReturnValueOnce(cold('-#', {}, apiError(401, 'auth.not-signed-in')));
                const online$ = hot('t-f-t', { t: true, f: false });
                expectObservable(
                    accountEffects.settlePendingSignOut(
                        online$,
                        stubApi({ signOutOwed }),
                        logger(),
                        pending,
                        ONLINE,
                        60_000,
                    ),
                    '^ 10ms !',
                ).toBe('');
                scheduler.flush();
                expect(signOutOwed).toHaveBeenCalledTimes(2);
                expect(pending.settle).toHaveBeenCalledTimes(1);
                expect(pending.isOwed()).toBe(false);
            });
        });

        it('FR-024: a sign-out owed but not stored (the browser refused) is logged, and the device still signs out', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const log = logger();
                const pending = { ...NOTHING_OWED, mark: vi.fn(() => false) };
                const actions$ = hot('a', { a: accountActions.signOutRequested() });
                expectObservable(accountEffects.signOut(actions$, stubApi({}), log, AGREED, OFFLINE, pending)).toBe(
                    'a',
                    { a: accountActions.signedOut() },
                );
                scheduler.flush();
                expect(log.warn).toHaveBeenCalledWith(expect.stringMatching(/could not be stored/i), {});
            });
        });

        it('FR-024: while online, an owed sign-out is retried every minute for the rest of the session until it is settled', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const pending = owed();
                const signOutOwed = vi
                    .fn()
                    .mockReturnValueOnce(cold('-#', {}, apiError(503)))
                    .mockReturnValueOnce(cold('-#', {}, apiError(503)))
                    .mockReturnValueOnce(cold('-x|', { x: undefined }));
                expectObservable(
                    accountEffects.settlePendingSignOut(
                        hot('t', { t: true }),
                        stubApi({ signOutOwed }),
                        logger(),
                        pending,
                        ONLINE,
                        60_000,
                    ),
                    '^ 200s !',
                ).toBe('');
                scheduler.flush();
                expect(signOutOwed).toHaveBeenCalledTimes(3);
                expect(pending.isOwed()).toBe(false);
            });
        });

        it('FR-024: offline, the minute retries send nothing', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const signOutOwed = vi.fn();
                expectObservable(
                    accountEffects.settlePendingSignOut(
                        hot('f', { f: false }),
                        stubApi({ signOutOwed }),
                        logger(),
                        owed(),
                        OFFLINE,
                        60_000,
                    ),
                    '^ 200s !',
                ).toBe('');
                scheduler.flush();
                expect(signOutOwed).not.toHaveBeenCalled();
            });
        });

        it('FR-024: the start-up check and the connection both settle the debt, with one request in flight, not two', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const pending = owed();
                const signOutOwed = vi.fn(() => cold('---x|', { x: undefined }));
                const me = vi.fn(() => cold('-#', {}, apiError(401, 'auth.not-signed-in')));
                const api = stubApi({ signOutOwed, me });
                expectObservable(
                    accountEffects.checkSession(
                        hot('a', { a: accountActions.sessionCheckRequested() }),
                        api,
                        logger(),
                        pending,
                    ),
                ).toBe('----r', { r: accountActions.sessionAbsent({ reason: 'none' }) });
                expectObservable(
                    accountEffects.settlePendingSignOut(hot('t', { t: true }), api, logger(), pending, ONLINE, 60_000),
                    '^ 10ms !',
                ).toBe('');
                scheduler.flush();
                expect(signOutOwed).toHaveBeenCalledTimes(1);
                expect(pending.settle).toHaveBeenCalledTimes(1);
            });
        });

        it('FR-024: with nothing owed, nothing is sent', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const signOutOwed = vi.fn();
                expectObservable(
                    accountEffects.settlePendingSignOut(
                        hot('t', { t: true }),
                        stubApi({ signOutOwed }),
                        logger(),
                        NOTHING_OWED,
                        ONLINE,
                        60_000,
                    ),
                    '^ 200s !',
                ).toBe('');
                scheduler.flush();
                expect(signOutOwed).not.toHaveBeenCalled();
            });
        });

        it('FR-024: the owed sign-out goes before the session check; settled, the check asks the server as usual', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const pending = owed();
                const calls: string[] = [];
                const api = stubApi({
                    signOutOwed: vi.fn(() => {
                        calls.push('sign-out');
                        return cold('-x|', { x: undefined });
                    }),
                    me: vi.fn(() => {
                        calls.push('me');
                        return cold('-#', {}, apiError(401, 'auth.not-signed-in'));
                    }),
                });
                const actions$ = hot('a', { a: accountActions.sessionCheckRequested() });
                expectObservable(accountEffects.checkSession(actions$, api, logger(), pending)).toBe('--r', {
                    r: accountActions.sessionAbsent({ reason: 'none' }),
                });
                scheduler.flush();
                expect(calls).toEqual(['sign-out', 'me']);
            });
        });

        it('FR-024: while the owed sign-out cannot be sent, the device stays signed out and the old session is never asked about', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const me = vi.fn();
                const api = stubApi({ signOutOwed: vi.fn(() => cold('-#', {}, apiError(0))), me });
                const actions$ = hot('a', { a: accountActions.sessionCheckRequested() });
                expectObservable(accountEffects.checkSession(actions$, api, logger(), owed())).toBe('-r', {
                    r: accountActions.sessionAbsent({ reason: 'none' }),
                });
                scheduler.flush();
                expect(me).not.toHaveBeenCalled();
            });
        });

        it('FR-024: sign-in waits for the owed sign-out, and is refused while it cannot be sent', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const signIn = vi.fn();
                const api = stubApi({ signOutOwed: vi.fn(() => cold('-#', {}, apiError(503))), signIn });
                const actions$ = hot('a', {
                    a: accountActions.signInSubmitted({
                        email: 'ann@example.com',
                        password: 'secret-123',
                        returnUrl: '/',
                    }),
                });
                expectObservable(accountEffects.signIn(actions$, api, logger(), ONLINE, owed())).toBe('-r', {
                    r: accountActions.signInFailed({
                        error: accountError('unavailable', ACCOUNT_MESSAGES.unavailable),
                    }),
                });
                scheduler.flush();
                expect(signIn).not.toHaveBeenCalled();
            });
        });
    });

    describe('PWA: the connection returning (User Story 5 scenario 3)', () => {
        const UNAVAILABLE: Session = {
            status: 'unavailable',
            error: { reason: 'unavailable', message: 'x', fieldIssues: [], retryAfterSeconds: null },
        };
        const SIGNED_IN: Session = { status: 'signed-in', account: ANN };

        it('QA 2026-12-06 BUG 5: an account unavailable since an offline start is asked about again once the connection returns', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const online$ = hot('f--t-f-t', { t: true, f: false });
                const session$ = hot('u-----s-', { u: UNAVAILABLE, s: SIGNED_IN });
                expectObservable(accountEffects.recheckSessionWhenOnline(online$, session$)).toBe('---c----', {
                    c: accountActions.sessionCheckRequested(),
                });
            });
        });

        it('QA 2026-12-06 BUG 5: a known session is not asked about again', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const online$ = hot('f--t', { t: true, f: false });
                const session$ = hot('s', { s: SIGNED_IN });
                expectObservable(accountEffects.recheckSessionWhenOnline(online$, session$)).toBe('');
            });
        });
    });

    describe('FR-025: an unavailable account is asked about again while online', () => {
        const UNAVAILABLE: Session = {
            status: 'unavailable',
            error: { reason: 'unavailable', message: 'x', fieldIssues: [], retryAfterSeconds: null },
        };
        const SIGNED_IN: Session = { status: 'signed-in', account: ANN };
        const failed = accountActions.sessionCheckFailed({
            error: { reason: 'unavailable', message: 'x', fieldIssues: [], retryAfterSeconds: null },
        });
        const recheck = (
            actions$: Observable<Action>,
            session$: Observable<Session>,
            isOnlineNow: () => boolean,
        ): Observable<Action> => accountEffects.recheckWhileUnavailable(actions$, session$, isOnlineNow, 15_000);

        it('FR-025: 15 s after a check that left the account unavailable, it asks again', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('f', { f: failed });
                const session$ = hot('u', { u: UNAVAILABLE });
                expectObservable(recheck(actions$, session$, () => true)).toBe('15000ms r', {
                    r: accountActions.sessionRecheckDue(),
                });
            });
        });

        it('FR-025: each failed re-check schedules the next one', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('f 15999ms f', { f: failed });
                const session$ = hot('u', { u: UNAVAILABLE });
                expectObservable(recheck(actions$, session$, () => true)).toBe('15000ms r 15999ms r', {
                    r: accountActions.sessionRecheckDue(),
                });
            });
        });

        it('FR-025: offline it does not ask (the connection returning does, User Story 5 scenario 3)', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('f', { f: failed });
                const session$ = hot('u', { u: UNAVAILABLE });
                expectObservable(recheck(actions$, session$, () => false)).toBe('');
            });
        });

        it('FR-025: an answer that arrives meanwhile ends the re-checks', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('f', { f: failed });
                const session$ = hot('u 9999ms s', { u: UNAVAILABLE, s: SIGNED_IN });
                expectObservable(recheck(actions$, session$, () => true)).toBe('');
            });
        });

        it('FR-025: a failed refresh of a known session is not re-checked this way (review finding 1 keeps it)', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('f', { f: failed });
                const session$ = hot('s', { s: SIGNED_IN });
                expectObservable(recheck(actions$, session$, () => true)).toBe('');
            });
        });
    });

    describe('PWA: account forms offline (FR-022)', () => {
        it('FR-022: offline, sign-in says it needs a connection and sends nothing', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const signIn = vi.fn();
                const actions$ = hot('a', {
                    a: accountActions.signInSubmitted({
                        email: 'ann@example.com',
                        password: 'secret-123',
                        returnUrl: '/',
                    }),
                });
                expectObservable(
                    accountEffects.signIn(actions$, stubApi({ signIn }), logger(), OFFLINE, NOTHING_OWED),
                ).toBe('r', {
                    r: accountActions.signInFailed({
                        error: accountError('unavailable', 'Signing in needs a connection.'),
                    }),
                });
                scheduler.flush();
                expect(signIn).not.toHaveBeenCalled();
            });
        });

        it('FR-022: offline, sign-up says creating an account needs a connection and sends nothing', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const signUp = vi.fn();
                const actions$ = hot('a', {
                    a: accountActions.signUpSubmitted({
                        email: 'ann@example.com',
                        password: 'secret-123',
                        returnUrl: '/',
                    }),
                });
                expectObservable(
                    accountEffects.signUp(actions$, stubApi({ signUp }), logger(), OFFLINE, NOTHING_OWED),
                ).toBe('r', {
                    r: accountActions.signUpFailed({
                        error: accountError('unavailable', 'Creating an account needs a connection.'),
                    }),
                });
                scheduler.flush();
                expect(signUp).not.toHaveBeenCalled();
            });
        });
    });
});
