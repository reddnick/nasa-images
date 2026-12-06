// The public entry of the platform domain (root CLAUDE.md → Architecture rules).
// The shell imports its components inside `@defer`; the lazy parent route its providers.
import { EnvironmentProviders } from '@angular/core';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { platformEffects } from './state/platform.effects';
import { platformReducer } from './state/platform.reducer';
import { PLATFORM_FEATURE_KEY } from './state/platform.selectors';

/**
 * The connection, versions and saved-content clearing of `platform/pwa` (plan «Platform»), provided on
 * the lazy parent after sync: its effects read the other domains' state through their indexes.
 */
export const PLATFORM_PROVIDERS: EnvironmentProviders[] = [
    provideState(PLATFORM_FEATURE_KEY, platformReducer),
    provideEffects(platformEffects),
];

export { AppVersionComponent } from './components/app-version/app-version.component';
export { OfflineStatusComponent } from './components/offline-status/offline-status.component';
export { UpdateBarComponent } from './components/update-bar/update-bar.component';
