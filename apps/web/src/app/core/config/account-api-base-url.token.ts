import { InjectionToken } from '@angular/core';

import { environment } from '../../../environments/environment';

/**
 * Base URL of the account API (auth/accounts plan «Web › HTTP and error mapping»).
 * Relative by default — the same origin, proxied in development — so the session
 * cookie stays host-only; an absolute URL serves a split-origin deployment.
 */
export const ACCOUNT_API_BASE_URL = new InjectionToken<string>('ACCOUNT_API_BASE_URL', {
    providedIn: 'root',
    factory: () => environment.accountApiBaseUrl,
});
