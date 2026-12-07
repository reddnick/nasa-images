import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { Actions, createEffect, ofType, ROOT_EFFECTS_INIT } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Action, Store } from '@ngrx/store';
import {
    catchError,
    defer,
    exhaustMap,
    filter,
    finalize,
    interval,
    map,
    merge,
    mergeMap,
    Observable,
    of,
    pairwise,
    shareReplay,
    switchMap,
    ignoreElements,
    takeUntil,
    tap,
    throwError,
    timer,
    withLatestFrom,
} from 'rxjs';

import { SessionEvents } from '../../../core/auth/session-events';
import { SignOutChecks } from '../../../core/auth/sign-out-checks';
import { toAppError } from '../../../core/error/app-error';
import { NETWORK_ONLINE, NETWORK_ONLINE_NOW } from '../../../core/lifecycle/online.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { AccountError, accountError, toAccountError } from '../data/account-errors';
import { ACCOUNT_MESSAGES } from '../data/account-messages';
import { AccountApi } from '../data/account.api';
import { Account } from '../data/account.models';
import { PendingSignOut } from '../data/pending-sign-out';
import { DEFAULT_RETURN_URL, safeReturnUrl } from '../guards/return-url';

import { AccountNotices } from './account-notices';
import { accountActions, SessionEndedElsewhere } from './account.actions';
import { AbsentReason, Session } from './account.reducer';
import { selectSession } from './account.selectors';

/**
 * The one value written to the browser profile (FR-010, cross-tab), never a secret: a timestamp, and — when
 * this tab found the session ended or deleted the account — why, one of a fixed set
 * (`SessionEndedElsewhere`, changed 2026-12-05). It only picks the words of an absence the server confirms.
 */
export const SESSION_CHANGED_KEY = 'account.session-changed';

/** Where a signed-out user is sent from the account page (plan «Web › Edge cases»). */
export const SIGN_IN_TO_ACCOUNT = '/account/sign-in?returnUrl=%2Faccount';

const ABSENT_REASON_BY_API_CODE: Readonly<Record<string, AbsentReason>> = {
    'auth.not-signed-in': 'none',
    'auth.session-expired': 'session-expired',
    'auth.account-deleted': 'account-deleted',
};

/**
 * Maps a failure to what the user reads, and logs every one (review finding
 * 2): the reason and a log-safe description of the cause — status, path, API
 * code, schema paths — never a body, a password or an email (FR-018).
 */
function mapped(error: unknown, logger: AppLogger, what: string): AccountError {
    const appError = toAppError(error);
    const result = toAccountError(appError);
    logger.warn(`Account ${what} failed`, { reason: result.reason, error: describeError(appError) });
    return result;
}

function isUnauthorised(error: unknown): boolean {
    return toAppError(error).status === 401;
}

function isChangedElsewhere(action: Action): action is ReturnType<typeof accountActions.sessionChangedElsewhere> {
    return action.type === accountActions.sessionChangedElsewhere.type;
}

const ENDED_ELSEWHERE: readonly SessionEndedElsewhere[] = ['session-expired', 'account-deleted', 'deleted-here'];

/** How a plain absence after another tab's change reads here (FR-010, changed 2026-12-05). */
const ABSENT_AFTER: Readonly<Record<SessionEndedElsewhere, AbsentReason>> = {
    'session-expired': 'session-expired',
    'account-deleted': 'account-deleted',
    'deleted-here': 'deleted-elsewhere',
};

/**
 * FR-010 (changed 2026-12-05): why another tab said the session ended — read from its broadcast only to
 * choose the words of an absence the server confirms, never to decide signed-in-ness. Anything else: `null`.
 */
function endedIn(value: string | null): SessionEndedElsewhere | null {
    if (value === null || !value.startsWith('{')) return null;
    try {
        const parsed: unknown = JSON.parse(value);
        if (typeof parsed !== 'object' || parsed === null || !('ended' in parsed)) return null;
        return ENDED_ELSEWHERE.find(reason => reason === parsed.ended) ?? null;
    } catch {
        return null;
    }
}

const CHECK_TRIGGERS: ReadonlySet<string> = new Set([
    ROOT_EFFECTS_INIT,
    accountActions.sessionCheckRequested.type,
    accountActions.sessionRecheckDue.type,
    accountActions.sessionChangedElsewhere.type,
]);

type Owed = Pick<PendingSignOut, 'isOwed' | 'mark' | 'settle'>;

/**
 * PWA FR-024: a server sign-out owed by a sign-out made offline goes before any other account request.
 * `true` once nothing is owed: nothing was, or the server answered `204` or `401` (the session is gone
 * either way). Anything else keeps it owed for the next connection — `false`.
 */
/** The settlement in flight per debt holder: two callers at start share one `DELETE /sessions/current`. */
const settlementsInFlight = new WeakMap<Owed, Observable<boolean>>();

function settleOwed(pending: Owed, api: AccountApi, logger: AppLogger): Observable<boolean> {
    return defer(() => {
        if (!pending.isOwed()) return of(true);
        const inFlight = settlementsInFlight.get(pending);
        if (inFlight) return inFlight;
        const settlement = api.signOutOwed().pipe(
            map(() => true),
            catchError((error: unknown) => {
                if (isUnauthorised(error)) return of(true);
                logger.warn('The server sign-out owed from offline failed; it waits for the next connection', {
                    error: describeError(toAppError(error)),
                });
                return of(false);
            }),
            tap(isSettled => {
                if (isSettled) pending.settle();
            }),
            finalize(() => settlementsInFlight.delete(pending)),
            shareReplay({ bufferSize: 1, refCount: false }),
        );
        settlementsInFlight.set(pending, settlement);
        return settlement;
    });
}

/**
 * FR-008, FR-009: who is signed in — at start-up, on request ("Try again",
 * after a cancelled sign-in) and when another tab changed the session
 * (FR-010: the server is asked, the storage message is never trusted).
 * PWA FR-024: an owed server sign-out goes first; while it cannot be sent the
 * device is signed out, and the old session is never asked about.
 */
const checkSession = createEffect(
    (
        actions$ = inject(Actions),
        api: AccountApi = inject(AccountApi),
        logger: AppLogger = inject(AppLogger),
        pending: Owed = inject(PendingSignOut),
    ) => {
        return actions$.pipe(
            filter((action: Action) => CHECK_TRIGGERS.has(action.type)),
            switchMap((trigger: Action) =>
                settleOwed(pending, api, logger).pipe(
                    switchMap(isSettled =>
                        isSettled
                            ? checkWith(api, logger, trigger)
                            : of(accountActions.sessionAbsent({ reason: 'none' })),
                    ),
                ),
            ),
        );
    },
    { functional: true },
);

function checkWith(api: AccountApi, logger: AppLogger, trigger: Action): Observable<Action> {
    return api.me().pipe(
        map(account => accountActions.sessionConfirmed({ account })),
        catchError((error: unknown) => {
            if (!isUnauthorised(error)) {
                return of(accountActions.sessionCheckFailed({ error: mapped(error, logger, 'session check') }));
            }
            const reason = ABSENT_REASON_BY_API_CODE[toAppError(error).apiCode ?? ''] ?? 'none';
            // FR-010 (changed 2026-12-05): after another tab's change, a session that is simply gone
            // reads as that tab found it — ended, deleted there, or signed out there.
            const elsewhere: AbsentReason | null = isChangedElsewhere(trigger)
                ? trigger.ended === null
                    ? 'signed-out-elsewhere'
                    : ABSENT_AFTER[trigger.ended]
                : null;
            return of(
                accountActions.sessionAbsent({
                    reason: elsewhere !== null && reason === 'none' ? elsewhere : reason,
                }),
            );
        }),
    );
}

/** Edge case "slow service, cancel": the server may have finished anyway, so the header asks it. */
const recheckAfterCancel = createEffect(
    (actions$ = inject(Actions)) => {
        return actions$.pipe(
            ofType(accountActions.signInCancelled, accountActions.signUpCancelled),
            map(() => accountActions.sessionCheckRequested()),
        );
    },
    { functional: true },
);

/**
 * A `201` is confirmed by `GET /accounts/me`: a `401` there means the browser
 * refused the cookie, and sign-in fails with a message to allow cookies
 * (owner, 2026-12-04). Any other failure of the confirmation keeps the
 * server's answer — the account was signed in, only the check is unknown.
 */
function confirmed(api: AccountApi, logger: AppLogger, account: Account, blockedMessage: string): Observable<Account> {
    return api.me().pipe(
        catchError((error: unknown) => {
            if (isUnauthorised(error)) {
                return throwError(() => accountError('cookies-blocked', blockedMessage));
            }
            const appError = toAppError(error);
            logger.warn('Sign-in confirmation failed; trusting the sign-in answer', {
                status: appError.status ?? null,
                error: describeError(appError),
            });
            return of(account);
        }),
    );
}

function isAccountError(value: unknown): value is AccountError {
    return typeof value === 'object' && value !== null && 'reason' in value && 'fieldIssues' in value;
}

/**
 * PWA FR-024: an owed server sign-out is sent before a sign-in or sign-up; while it cannot be, they are
 * refused as unavailable, so no new session is opened next to the old one.
 */
function afterOwed<T>(pending: Owed, api: AccountApi, logger: AppLogger, then: () => Observable<T>): Observable<T> {
    return settleOwed(pending, api, logger).pipe(
        switchMap(isSettled =>
            isSettled ? then() : throwError(() => accountError('unavailable', ACCOUNT_MESSAGES.unavailable)),
        ),
    );
}

/** FR-007: a double submit is ignored (`exhaustMap`); Cancel aborts the request. */
const signIn = createEffect(
    (
        actions$ = inject(Actions),
        api: AccountApi = inject(AccountApi),
        logger: AppLogger = inject(AppLogger),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        pending: Owed = inject(PendingSignOut),
    ) => {
        return actions$.pipe(
            ofType(accountActions.signInSubmitted),
            exhaustMap(({ email, password, returnUrl }) =>
                // PWA FR-022: offline, signing in says it needs a connection and sends nothing.
                (isOnlineNow()
                    ? afterOwed(pending, api, logger, () => api.signIn({ email, password }))
                    : throwError(() => accountError('unavailable', ACCOUNT_MESSAGES.signInNeedsConnection))
                ).pipe(
                    switchMap(account => confirmed(api, logger, account, ACCOUNT_MESSAGES.cookiesBlocked)),
                    map(account => accountActions.signInSucceeded({ account, returnUrl })),
                    catchError((error: unknown) =>
                        of(
                            accountActions.signInFailed({
                                error: isAccountError(error) ? error : mapped(error, logger, 'sign-in'),
                            }),
                        ),
                    ),
                    takeUntil(actions$.pipe(ofType(accountActions.signInCancelled))),
                ),
            ),
        );
    },
    { functional: true },
);

/** FR-001: as sign-in — the API creates the account and its session in one request. */
const signUp = createEffect(
    (
        actions$ = inject(Actions),
        api: AccountApi = inject(AccountApi),
        logger: AppLogger = inject(AppLogger),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        pending: Owed = inject(PendingSignOut),
    ) => {
        return actions$.pipe(
            ofType(accountActions.signUpSubmitted),
            exhaustMap(({ email, password, returnUrl }) =>
                // PWA FR-022: offline, creating an account says it needs a connection and sends nothing.
                (isOnlineNow()
                    ? afterOwed(pending, api, logger, () => api.signUp({ email, password }))
                    : throwError(() => accountError('unavailable', ACCOUNT_MESSAGES.signUpNeedsConnection))
                ).pipe(
                    // Changed 2026-12-04: the account exists now — say so, and send the user to sign in.
                    switchMap(account => confirmed(api, logger, account, ACCOUNT_MESSAGES.createdCookiesBlocked)),
                    map(account => accountActions.signUpSucceeded({ account, returnUrl })),
                    catchError((error: unknown) =>
                        of(
                            accountActions.signUpFailed({
                                error: isAccountError(error) ? error : mapped(error, logger, 'sign-up'),
                            }),
                        ),
                    ),
                    takeUntil(actions$.pipe(ofType(accountActions.signUpCancelled))),
                ),
            ),
        );
    },
    { functional: true },
);

/**
 * FR-010: a failure keeps this device signed in and says so. Sync FR-022:
 * whoever registered a check (sync's warning about changes not sent yet) is
 * asked first, before `DELETE /sessions/current`; a refusal cancels it.
 */
const signOut = createEffect(
    (
        actions$ = inject(Actions),
        api: AccountApi = inject(AccountApi),
        logger: AppLogger = inject(AppLogger),
        checks: Pick<SignOutChecks, 'confirm'> = inject(SignOutChecks),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        pending: Owed = inject(PendingSignOut),
    ) => {
        return actions$.pipe(
            ofType(accountActions.signOutRequested),
            exhaustMap(() =>
                checks.confirm().pipe(
                    mergeMap(isAgreed => {
                        if (!isAgreed) return of(accountActions.signOutCancelled());
                        // PWA FR-024: offline, the device signs out at once; the server's part waits.
                        if (!isOnlineNow()) {
                            if (!pending.mark()) {
                                logger.warn(
                                    'The server sign-out owed from offline could not be stored; it is retried until this tab closes',
                                    {},
                                );
                            }
                            return of(accountActions.signedOut());
                        }
                        return api.signOut().pipe(
                            map(() => accountActions.signedOut()),
                            catchError((error: unknown) =>
                                of(accountActions.signOutFailed({ error: mapped(error, logger, 'sign-out') })),
                            ),
                        );
                    }),
                ),
            ),
        );
    },
    { functional: true },
);

/** PWA FR-024: how often an owed sign-out is tried again while online, for the rest of the session. */
export const OWED_SIGN_OUT_RETRY_MS = 60_000;

/**
 * PWA FR-024: an owed server sign-out is sent when the app starts online, whenever the connection returns,
 * and every minute while online until it is settled — a debt the browser refused to store lives only as
 * long as this tab, so it must not wait for the next start.
 */
const settlePendingSignOut = createEffect(
    (
        online$: Observable<boolean> = inject(NETWORK_ONLINE),
        api: AccountApi = inject(AccountApi),
        logger: AppLogger = inject(AppLogger),
        pending: Owed = inject(PendingSignOut),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        retryMs: number = OWED_SIGN_OUT_RETRY_MS,
    ) => {
        return merge(online$.pipe(filter(Boolean)), interval(retryMs).pipe(filter(() => isOnlineNow()))).pipe(
            filter(() => pending.isOwed()),
            exhaustMap(() => settleOwed(pending, api, logger)),
            ignoreElements(),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * PWA User Story 5 scenario 3 (QA 2026-12-06 BUG 5): an account unavailable since a start offline is asked
 * about again as soon as the connection returns — what "Try again" does — so sync can send what waits
 * (sync/user-data FR-015: within 10 s of the connection returning). A known session is not asked again.
 */
const recheckSessionWhenOnline = createEffect(
    (
        online$: Observable<boolean> = inject(NETWORK_ONLINE),
        session$: Observable<Session> = inject(Store).select(selectSession),
    ) => {
        return online$.pipe(
            pairwise(),
            filter(([wasOnline, isOnline]) => !wasOnline && isOnline),
            withLatestFrom(session$),
            filter(([, session]) => session.status === 'unavailable'),
            map(() => accountActions.sessionCheckRequested()),
        );
    },
    { functional: true },
);

/** FR-025: how long after a failed check an account found unavailable is asked about again. */
export const UNAVAILABLE_RECHECK_MS = 15_000;

/**
 * FR-025 (added 2026-12-07, owner: "Ping + auto-retry"): a free API instance wakes from sleep in about a
 * minute, longer than a check waits. While online, an account still unavailable after a failed check is
 * asked about again 15 s later; a failed re-check schedules the next, an answer ends the chain. Offline the
 * chain stops — `recheckSessionWhenOnline` starts it again when the connection returns.
 */
const recheckWhileUnavailable = createEffect(
    (
        actions$ = inject(Actions),
        session$: Observable<Session> = inject(Store).select(selectSession),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        afterMs: number = UNAVAILABLE_RECHECK_MS,
    ) => {
        return actions$.pipe(
            ofType(accountActions.sessionCheckFailed),
            switchMap(() => timer(afterMs)),
            withLatestFrom(session$),
            filter(([, session]) => session.status === 'unavailable' && isOnlineNow()),
            map(() => accountActions.sessionRecheckDue()),
        );
    },
    { functional: true },
);

/** FR-013 */
const signOutOthers = createEffect(
    (actions$ = inject(Actions), api: AccountApi = inject(AccountApi), logger: AppLogger = inject(AppLogger)) => {
        return actions$.pipe(
            ofType(accountActions.signOutOthersRequested),
            exhaustMap(() =>
                api.signOutOthers().pipe(
                    map(() => accountActions.signOutOthersSucceeded()),
                    catchError((error: unknown) =>
                        of(accountActions.signOutOthersFailed({ error: mapped(error, logger, 'sign-out of others') })),
                    ),
                ),
            ),
        );
    },
    { functional: true },
);

/** FR-015 */
const changePassword = createEffect(
    (actions$ = inject(Actions), api: AccountApi = inject(AccountApi), logger: AppLogger = inject(AppLogger)) => {
        return actions$.pipe(
            ofType(accountActions.passwordChangeSubmitted),
            exhaustMap(({ currentPassword, newPassword }) =>
                api.changePassword({ currentPassword, newPassword }).pipe(
                    map(() => accountActions.passwordChangeSucceeded()),
                    catchError((error: unknown) =>
                        of(accountActions.passwordChangeFailed({ error: mapped(error, logger, 'password change') })),
                    ),
                ),
            ),
        );
    },
    { functional: true },
);

/** FR-016, FR-017 */
const deleteAccount = createEffect(
    (actions$ = inject(Actions), api: AccountApi = inject(AccountApi), logger: AppLogger = inject(AppLogger)) => {
        return actions$.pipe(
            ofType(accountActions.deletionSubmitted),
            exhaustMap(({ confirmation }) =>
                api.deleteAccount(confirmation).pipe(
                    map(() => accountActions.accountDeleted({ way: confirmation.confirmation })),
                    catchError((error: unknown) =>
                        of(accountActions.deletionFailed({ error: mapped(error, logger, 'deletion') })),
                    ),
                ),
            ),
        );
    },
    { functional: true },
);

/** Review finding 7: a navigation the router refuses or fails is logged, never dropped. */
function go(router: Router, logger: AppLogger, target: string): void {
    router.navigateByUrl(target).catch((error: unknown) => {
        logger.error('Account navigation failed', { target, error: describeError(error) });
    });
}

/**
 * After sign-in/up, to the `returnUrl` — always through `safeReturnUrl`, the
 * one gate against an open redirect (review finding 8): the raw query
 * parameter travels in the action and is checked only here. After sign-out
 * and deletion, to the search.
 */
const navigate = createEffect(
    (actions$ = inject(Actions), router: Router = inject(Router), logger: AppLogger = inject(AppLogger)) => {
        const afterSignIn$ = actions$.pipe(
            ofType(accountActions.signInSucceeded, accountActions.signUpSucceeded),
            map(({ returnUrl }) => safeReturnUrl(returnUrl)),
        );
        const afterLeaving$ = actions$.pipe(
            ofType(accountActions.signedOut, accountActions.accountDeleted),
            map(() => DEFAULT_RETURN_URL),
        );
        return merge(afterSignIn$, afterLeaving$).pipe(tap(target => go(router, logger, target)));
    },
    { functional: true, dispatch: false },
);

/**
 * Edge case "expired while a form is open": the account page cannot stay
 * once the session ended on its own; the user signs in again and returns.
 */
const leaveAccountPage = createEffect(
    (actions$ = inject(Actions), router: Router = inject(Router), logger: AppLogger = inject(AppLogger)) => {
        return actions$.pipe(
            ofType(accountActions.sessionLost, accountActions.sessionAbsent),
            filter(action => action.reason !== 'none'),
            filter(() => router.url.split(/[?#]/)[0] === '/account'),
            tap(() => go(router, logger, SIGN_IN_TO_ACCOUNT)),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * FR-010: every change of signed-in-ness this tab makes is told to the other
 * tabs of the profile. Re-check results are not broadcast, so tabs never
 * ping-pong; a tab never hears its own write.
 */
const broadcast = createEffect(
    (actions$ = inject(Actions), storage: BrowserStorage = inject(BrowserStorage), now: () => number = Date.now) => {
        return actions$.pipe(
            ofType(
                accountActions.signInSucceeded,
                accountActions.signUpSucceeded,
                accountActions.signedOut,
                accountActions.accountDeleted,
                accountActions.sessionLost,
            ),
            // A lost session or a deletion says why (changed 2026-12-05), so the other tabs say what this one says.
            tap(action => storage.set(SESSION_CHANGED_KEY, broadcastOf(action, now()))),
        );
    },
    { functional: true, dispatch: false },
);

/** What `broadcast` writes: the time, and why the session ended when it did (FR-010, changed 2026-12-05). */
function broadcastOf(action: Action, at: number): string {
    if (isSessionLost(action)) return JSON.stringify({ at, ended: action.reason });
    if (action.type === accountActions.accountDeleted.type) return JSON.stringify({ at, ended: 'deleted-here' });
    return String(at);
}

function isSessionLost(action: Action): action is ReturnType<typeof accountActions.sessionLost> {
    return action.type === accountActions.sessionLost.type;
}

/** FR-010: another tab changed the session — ask the server, never trust the message. */
const listenOtherTabs = createEffect(
    (storage: BrowserStorage = inject(BrowserStorage)) => {
        return storage
            .changes(SESSION_CHANGED_KEY)
            .pipe(
                map(() => accountActions.sessionChangedElsewhere({ ended: endedIn(storage.get(SESSION_CHANGED_KEY)) })),
            );
    },
    { functional: true },
);

/** sync FR-017, FR-024: core reported a session the server stopped accepting. */
const reportSessionLoss = createEffect(
    (events: SessionEvents = inject(SessionEvents)) => {
        return events.lost$.pipe(map(reason => accountActions.sessionLost({ reason })));
    },
    { functional: true },
);

type Noticed =
    | ReturnType<typeof accountActions.signedOut>
    | ReturnType<typeof accountActions.signOutFailed>
    | ReturnType<typeof accountActions.sessionLost>
    | ReturnType<typeof accountActions.sessionAbsent>
    | ReturnType<typeof accountActions.accountDeleted>;

function noticeFor(action: Noticed): string | null {
    switch (action.type) {
        case accountActions.signedOut.type:
            return ACCOUNT_MESSAGES.signedOut;
        case accountActions.signOutFailed.type:
            return ACCOUNT_MESSAGES.signOutFailed;
        case accountActions.accountDeleted.type:
            return ACCOUNT_MESSAGES.deletedHere;
        case accountActions.sessionLost.type:
        case accountActions.sessionAbsent.type:
            return action.reason === 'session-expired'
                ? ACCOUNT_MESSAGES.sessionExpired
                : action.reason === 'account-deleted'
                  ? ACCOUNT_MESSAGES.accountDeleted
                  : action.reason === 'signed-out-elsewhere'
                    ? ACCOUNT_MESSAGES.signedOutElsewhere
                    : action.reason === 'deleted-elsewhere'
                      ? ACCOUNT_MESSAGES.deletedHere
                      : null;
    }
}

/** What happened to the session, said once in a polite live region (FR-010, sync FR-017/FR-024). */
const notify = createEffect(
    (actions$ = inject(Actions), notices: AccountNotices = inject(AccountNotices)) => {
        return actions$.pipe(
            ofType(
                accountActions.signedOut,
                accountActions.signOutFailed,
                accountActions.sessionLost,
                accountActions.sessionAbsent,
                accountActions.accountDeleted,
            ),
            map(noticeFor),
            filter((message): message is string => message !== null),
            tap(message => void notices.show(message)),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * Review finding 1: a re-check that fails while the session is known keeps
 * that session (the header does not flicker) — but not silently: the user
 * is told the status may be out of date. The first check failing needs no
 * notice; the header and the account page already say "unavailable".
 */
const reportRefreshFailure = createEffect(
    (actions$ = inject(Actions), store = inject(Store), notices: AccountNotices = inject(AccountNotices)) => {
        return actions$.pipe(
            ofType(accountActions.sessionCheckFailed),
            concatLatestFrom(() => store.select(selectSession)),
            filter(([, session]) => session.status === 'signed-in' || session.status === 'signed-out'),
            tap(() => void notices.show(ACCOUNT_MESSAGES.refreshFailed)),
        );
    },
    { functional: true, dispatch: false },
);

export const accountEffects = {
    checkSession,
    recheckAfterCancel,
    signIn,
    signUp,
    signOut,
    settlePendingSignOut,
    recheckSessionWhenOnline,
    recheckWhileUnavailable,
    signOutOthers,
    changePassword,
    deleteAccount,
    navigate,
    leaveAccountPage,
    broadcast,
    listenOtherTabs,
    reportSessionLoss,
    notify,
    reportRefreshFailure,
};
