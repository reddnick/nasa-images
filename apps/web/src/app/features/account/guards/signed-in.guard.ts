import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';

import { knownSession } from './known-session';

/**
 * The account page (plan «Web › Domain and routes»): signed in passes;
 * signed out goes to sign-in and comes back; "unavailable" passes so the
 * page renders its error state with a retry (FR-022).
 */
export const signedInGuard: CanActivateFn = (_route, state) => {
    const router = inject(Router);
    return knownSession().pipe(
        map(session =>
            session.status === 'signed-out'
                ? router.createUrlTree(['/account/sign-in'], { queryParams: { returnUrl: state.url } })
                : true,
        ),
    );
};
