import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map } from 'rxjs';

import { knownSession } from './known-session';

/** Sign-in and sign-up: a signed-in user is sent to the account page instead. */
export const signedOutGuard: CanActivateFn = () => {
    const router = inject(Router);
    return knownSession().pipe(
        map(session => (session.status === 'signed-in' ? router.createUrlTree(['/account']) : true)),
    );
};
