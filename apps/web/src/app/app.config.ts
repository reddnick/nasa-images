import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withNoHttpTransferCache } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideServiceWorker, SwRegistrationOptions } from '@angular/service-worker';
import { provideStore } from '@ngrx/store';

import { routes } from './app.routes';
import { cacheInterceptor } from './core/http/cache.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { retryInterceptor } from './core/http/retry.interceptor';
import { sessionInterceptor } from './core/http/session.interceptor';
import { provideTakeoverMark } from './core/lifecycle/takeover';
import { swRegistrationOptions, WORKER_SCRIPT } from './core/pwa/sw-registration';
import { provideDevtools } from './core/store/devtools.providers';
import { ACCOUNT_PROVIDERS } from './features/account';

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        provideRouter(routes),
        // platform/prerender Q2 (ADR-0013): the browser takes over the prebuilt page's DOM instead of redrawing
        // it. No HTTP transfer cache: nothing fetched while a page is built may travel inside it (FR-005).
        provideClientHydration(withNoHttpTransferCache()),
        // `<html data-app-ready>` once the first page is drawn: the load watchdog and the perf probe read it.
        provideTakeoverMark(),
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
        ACCOUNT_PROVIDERS,
        // Dev builds only, with passwords redacted (auth/accounts FR-018); a production build has no devtools code.
        provideDevtools(),
        // platform/pwa (ADR-0010): the Angular worker, off in development, registered once the first page is
        // usable (FR-003). The override is the documented way to compute the options.
        provideServiceWorker(WORKER_SCRIPT),
        { provide: SwRegistrationOptions, useFactory: swRegistrationOptions },
    ],
};
