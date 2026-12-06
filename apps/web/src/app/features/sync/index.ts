// The public entry of the sync domain (root CLAUDE.md → Architecture rules).
// The app shell imports from here and nowhere deeper; no other domain imports sync.
import { EnvironmentProviders, inject, provideEnvironmentInitializer } from '@angular/core';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { DeviceCopyGate } from '../../core/auth/device-copy-gate';

import { SyncDeviceCopy } from './data/device-copy';
import { syncEffects } from './state/sync.effects';
import { syncFeature } from './state/sync.reducer';

/**
 * FR-017 (changed 2026-12-04): while the browser profile holds an account's
 * copy, nothing of it is shown until sync knows the session — read from the
 * stored meta, before the history and the annotations restore themselves.
 * Provided first on the route, ahead of `HISTORY_PROVIDERS` and
 * `ANNOTATIONS_PROVIDERS`: their effects start in provider order.
 */
export const SYNC_GATE_PROVIDERS: EnvironmentProviders[] = [
    provideEnvironmentInitializer(() => {
        if (inject(SyncDeviceCopy).holdsAccountCopy()) inject(DeviceCopyGate).hold();
    }),
];

/**
 * Sync's state and effects (ADR-0002), provided on the lazy route around
 * every page next to the history and the annotations it keeps in step
 * (sync plan «Registration»): sign-out and deletion happen on `/account`,
 * and the account's copy must leave the device there too (FR-021, FR-022).
 */
export const SYNC_PROVIDERS: EnvironmentProviders[] = [provideState(syncFeature), provideEffects(syncEffects)];

export { SyncIndicatorComponent } from './components/sync-indicator/sync-indicator.component';
export { selectInboxWaiting, selectIsIndicatorShown } from './state/sync.selectors';
