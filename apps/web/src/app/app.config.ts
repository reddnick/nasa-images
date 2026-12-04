import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideStore } from '@ngrx/store';
import { provideStoreDevtools } from '@ngrx/store-devtools';

import { routes } from './app.routes';
import { cacheInterceptor } from './core/http/cache.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { retryInterceptor } from './core/http/retry.interceptor';
import { sessionInterceptor } from './core/http/session.interceptor';
import { redactSecrets } from './core/store/devtools-sanitizer';
import { ACCOUNT_PROVIDERS } from './features/account';

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        provideRouter(routes),
        // `withFetch` lets an abandoned request (switchMap on a new phrase) really abort — FR-005.
        // Order = outermost first: retry re-runs cache + error; both see AppErrors because `error` runs innermost.
        // `session` sits just outside `error`, so it reports a lost session from mapped AppErrors (auth/accounts).
        provideHttpClient(
            withFetch(),
            withInterceptors([retryInterceptor, cacheInterceptor, sessionInterceptor, errorInterceptor]),
        ),
        // Feature state registers itself on its route (ADR-0002); the root store only carries the checks —
        // except the account, which the header reads on every page from start-up (auth/accounts plan «Web › State»).
        provideStore(
            {},
            {
                runtimeChecks: {
                    strictStateImmutability: true,
                    strictActionImmutability: true,
                    strictStateSerializability: true,
                    strictActionSerializability: true,
                    strictActionTypeUniqueness: true,
                },
            },
        ),
        // FR-018 (auth/accounts): no password ever reaches the devtools extension, even with logOnly.
        ACCOUNT_PROVIDERS,
        provideStoreDevtools({
            maxAge: 50,
            logOnly: !isDevMode(),
            connectInZone: false,
            actionSanitizer: redactSecrets,
        }),
    ],
};
