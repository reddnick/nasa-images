import { provideHttpClient, withFetch } from '@angular/common/http';
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideStore } from '@ngrx/store';
import { provideStoreDevtools } from '@ngrx/store-devtools';
import Aura from '@primeuix/themes/aura';
import { providePrimeNG } from 'primeng/config';

import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
    providers: [
        provideBrowserGlobalErrorListeners(),
        provideRouter(routes),
        // `withFetch` lets an abandoned request (switchMap on a new phrase) really abort — FR-005.
        provideHttpClient(withFetch()),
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
                preset: Aura,
                options: {
                    darkModeSelector: 'system',
                    cssLayer: { name: 'primeng', order: 'theme, base, primeng' },
                },
            },
        }),
    ],
};
