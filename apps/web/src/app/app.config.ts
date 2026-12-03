import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideStore } from '@ngrx/store';
import { provideStoreDevtools } from '@ngrx/store-devtools';
import { providePrimeNG } from 'primeng/config';

import { routes } from './app.routes';
import { cacheInterceptor } from './core/http/cache.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { retryInterceptor } from './core/http/retry.interceptor';
import { AuraPreset } from './core/theme/aura.preset';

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
        provideEffects(),
        provideStoreDevtools({ maxAge: 50, logOnly: !isDevMode(), connectInZone: false }),
        // ADR-0004: PrimeNG styled mode, Aura preset, dark mode follows the OS.
        providePrimeNG({
            ripple: false,
            theme: {
                preset: AuraPreset,
                options: {
                    darkModeSelector: 'system',
                    cssLayer: { name: 'primeng', order: 'theme, base, primeng' },
                },
            },
        }),
    ],
};
