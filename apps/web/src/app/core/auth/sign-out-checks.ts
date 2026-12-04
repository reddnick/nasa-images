import { inject, Injectable } from '@angular/core';
import { catchError, concatMap, defer, first, from, last, Observable, of, takeWhile } from 'rxjs';

import { AppLogger } from '../logging/app-logger';

/** Asked before signing out: `true` lets the sign-out go ahead, `false` cancels it. */
export type SignOutCheck = () => Observable<boolean>;

/**
 * The seam between the account feature and whoever must be asked before a
 * sign-out (sync plan «Dependencies on the auth web half», FR-022): sync
 * registers a check that warns about changes not yet sent; the account
 * effects call `confirm()` before `DELETE /sessions/current`. Core holds the
 * list, so account never imports sync and sync never imports account
 * internals.
 */
@Injectable({ providedIn: 'root' })
export class SignOutChecks {
    private readonly logger = inject(AppLogger);
    private readonly checks = new Set<SignOutCheck>();

    /** Adds a check; the returned function removes it. */
    register(check: SignOutCheck): () => void {
        this.checks.add(check);
        return () => this.checks.delete(check);
    }

    /**
     * Cold: asks every registered check in turn — never two dialogs at once —
     * and stops at the first refusal. Nothing registered: `true`. A check that
     * fails counts as agreeing and is logged: a bug must never lock the user
     * into an account on a shared computer.
     */
    confirm(): Observable<boolean> {
        return defer(() => from([...this.checks])).pipe(
            concatMap(check => this.ask(check)),
            takeWhile(agreed => agreed, true),
            last(undefined, true),
        );
    }

    private ask(check: SignOutCheck): Observable<boolean> {
        return defer(check).pipe(
            // The first answer decides; a check that completes without one agrees.
            first(undefined, true),
            catchError((error: unknown) => {
                this.logger.warn('A sign-out check failed; signing out without it', { error });
                return of(true);
            }),
        );
    }
}
