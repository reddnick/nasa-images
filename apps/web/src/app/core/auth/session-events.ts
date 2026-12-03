import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

/** Why the server stopped accepting this device's session while it was in use. */
export type SessionLossReason = 'session-expired' | 'account-deleted';

/**
 * The seam between core HTTP and the account feature (auth/accounts plan
 * «Session lost while in use»): `session.interceptor.ts` reports a lost
 * session from any domain's request, the account effects listen and turn
 * it into an action. Core never imports a feature.
 */
@Injectable({ providedIn: 'root' })
export class SessionEvents {
    private readonly lost = new Subject<SessionLossReason>();

    /** Hot: listeners hear only the losses reported after they subscribe. */
    readonly lost$: Observable<SessionLossReason> = this.lost.asObservable();

    report(reason: SessionLossReason): void {
        this.lost.next(reason);
    }
}
