import { inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { filter, Observable, take } from 'rxjs';

import { Session } from '../state/account.reducer';
import { selectSession } from '../state/account.selectors';

/** The session once the start-up check has an answer (FR-008): guards wait, they never guess. */
export function knownSession(): Observable<Exclude<Session, { status: 'checking' }>> {
    return inject(Store)
        .select(selectSession)
        .pipe(
            filter((session): session is Exclude<Session, { status: 'checking' }> => session.status !== 'checking'),
            take(1),
        );
}
