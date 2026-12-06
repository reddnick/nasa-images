import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, mergeMap, Observable, of, throwError, timeout } from 'rxjs';

import { ACCOUNT_API_BASE_URL } from '../../../core/config/account-api-base-url.token';
import { createAppError } from '../../../core/error/app-error';
import { REPORTS_SESSION_LOSS, RETRY_POLICY } from '../../../core/http/http-context.tokens';

import { toAccount } from './account.mapper';
import { Account, Credentials, DeletionConfirmation, PasswordChange } from './account.models';
import { accountEnvelopeSchema } from './account.schemas';

/** An account request with no answer by then fails as "unavailable" (FR-022) and is aborted. */
export const ACCOUNT_REQUEST_TIMEOUT_MS = 15_000;

/** The start-up check is a safe GET: one retry after 1 s (plan «Who is signed in at start-up»). */
const SESSION_CHECK_RETRY = { delaysMs: [1000] } as const;

/**
 * The only place that talks to the account API (auth/accounts plan «API
 * contract»): one method per endpoint. Every call sends the session cookie
 * (`withCredentials`, so a split-origin deployment also works), times out
 * after 15 s, and validates any account it receives. Errors arrive as
 * `AppError`s from `core/http/error.interceptor.ts`.
 */
@Injectable({ providedIn: 'root' })
export class AccountApi {
    private readonly http = inject(HttpClient);
    private readonly baseUrl = inject(ACCOUNT_API_BASE_URL);

    /** FR-008, FR-009: who this device is signed in as. */
    me(): Observable<Account> {
        const context = new HttpContext().set(RETRY_POLICY, SESSION_CHECK_RETRY).set(REPORTS_SESSION_LOSS, false);
        return this.limit(this.http.get<unknown>(this.url('/accounts/me'), { withCredentials: true, context })).pipe(
            mergeMap(body => this.toAccount(body)),
        );
    }

    /** FR-001: creates the account and signs this device in. */
    signUp(credentials: Credentials): Observable<Account> {
        return this.limit(this.http.post<unknown>(this.url('/accounts'), credentials, { withCredentials: true })).pipe(
            mergeMap(body => this.toAccount(body)),
        );
    }

    /** FR-007 */
    signIn(credentials: Credentials): Observable<Account> {
        return this.limit(this.http.post<unknown>(this.url('/sessions'), credentials, { withCredentials: true })).pipe(
            mergeMap(body => this.toAccount(body)),
        );
    }

    /** FR-010: idempotent — an expired or missing session is already signed out. */
    signOut(): Observable<void> {
        return this.empty(this.http.delete<unknown>(this.url('/sessions/current'), { withCredentials: true }));
    }

    /**
     * PWA FR-024: the server sign-out owed by a sign-out made offline. The device is already signed out,
     * so a `401` (the session is gone anyway) settles it and is never reported as a lost session.
     */
    signOutOwed(): Observable<void> {
        const context = new HttpContext().set(REPORTS_SESSION_LOSS, false);
        return this.empty(this.http.delete<unknown>(this.url('/sessions/current'), { withCredentials: true, context }));
    }

    /** FR-013 */
    signOutOthers(): Observable<void> {
        return this.empty(this.http.delete<unknown>(this.url('/sessions/others'), { withCredentials: true }));
    }

    /** FR-015 */
    changePassword(change: PasswordChange): Observable<void> {
        return this.empty(this.http.put<unknown>(this.url('/accounts/me/password'), change, { withCredentials: true }));
    }

    /** FR-016, FR-017 */
    deleteAccount(confirmation: DeletionConfirmation): Observable<void> {
        return this.empty(
            this.http.delete<unknown>(this.url('/accounts/me'), { body: confirmation, withCredentials: true }),
        );
    }

    private url(path: string): string {
        return `${this.baseUrl}${path}`;
    }

    /** Unsubscribing on timeout aborts the request (`withFetch`). */
    private limit<T>(request: Observable<T>): Observable<T> {
        return request.pipe(
            timeout({
                first: ACCOUNT_REQUEST_TIMEOUT_MS,
                with: () => throwError(() => createAppError('network.unavailable')),
            }),
        );
    }

    /** `204`: no body to read. */
    private empty(request: Observable<unknown>): Observable<void> {
        return this.limit(request).pipe(map((): void => undefined));
    }

    /** AppError stays a plain object (it may reach NgRx state), so it is raised as a notification. */
    private toAccount(body: unknown): Observable<Account> {
        const parsed = accountEnvelopeSchema.safeParse(body);
        if (!parsed.success) {
            return throwError(() => createAppError('response.invalid', { cause: parsed.error }));
        }
        return of(toAccount(parsed.data.data));
    }
}
