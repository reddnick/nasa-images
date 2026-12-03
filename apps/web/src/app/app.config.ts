import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideState, provideStore } from '@ngrx/store';
import { provideStoreDevtools } from '@ngrx/store-devtools';

import { routes } from './app.routes';
import { cacheInterceptor } from './core/http/cache.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { retryInterceptor } from './core/http/retry.interceptor';
import { HISTORY_FEATURE_KEY, historyEffects, historyReducer } from './features/search';

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        provideRouter(routes),
        // `withFetch` lets an abandoned request (switchMap on a new phrase) really abort — FR-005.
        // Order = outermost first: retry re-runs cache + error; both see AppErrors because `error` runs innermost.
        provideHttpClient(withFetch(), withInterceptors([retryInterceptor, cacheInterceptor, errorInterceptor])),
        // Feature state registers itself on its route (ADR-0002); the root store only carries the checks.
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
        // Query history is app-wide and must be hydrated before the first keystroke (query-history plan).
        provideState(HISTORY_FEATURE_KEY, historyReducer),
        provideEffects(historyEffects),
        provideStoreDevtools({ maxAge: 50, logOnly: !isDevMode(), connectInZone: false }),
    ],
};
