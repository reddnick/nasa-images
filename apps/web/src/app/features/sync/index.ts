// The public entry of the sync domain (root CLAUDE.md → Architecture rules).
// The app shell imports from here and nowhere deeper; no other domain imports sync.
import { EnvironmentProviders } from '@angular/core';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { syncEffects } from './state/sync.effects';
import { syncFeature } from './state/sync.reducer';

/**
 * Sync's state and effects (ADR-0002), provided on the lazy route around
 * every page next to the history and the annotations it keeps in step
 * (sync plan «Registration»): sign-out and deletion happen on `/account`,
 * and the account's copy must leave the device there too (FR-021, FR-022).
 */
export const SYNC_PROVIDERS: EnvironmentProviders[] = [provideState(syncFeature), provideEffects(syncEffects)];

export { SyncIndicatorComponent } from './components/sync-indicator/sync-indicator.component';
