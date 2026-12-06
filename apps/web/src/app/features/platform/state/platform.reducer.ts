import { createReducer, on } from '@ngrx/store';

import { platformActions, SwitchReason } from './platform.actions';

/** FR-013–FR-016: where this tab stands with versions (plan «Platform › Updates»). */
export type UpdateState =
    | { readonly status: 'current' }
    /** The notice is shown. */
    | { readonly status: 'available'; readonly version: string }
    | { readonly status: 'dismissed'; readonly version: string }
    /** The tab reloads into the newest version as soon as nothing of FR-015 is in progress. */
    | { readonly status: 'switching'; readonly reason: SwitchReason };

export interface PlatformState {
    /** FR-020: `SwUpdate.isEnabled` — without a worker nothing about updates is shown. */
    readonly isSupported: boolean;
    /** FR-019 */
    readonly online: boolean;
    readonly update: UpdateState;
}

export const initialPlatformState: PlatformState = {
    isSupported: false,
    online: true,
    update: { status: 'current' },
};

export const platformReducer = createReducer<PlatformState>(
    initialPlatformState,
    on(platformActions.started, (state, { isSupported }): PlatformState => ({ ...state, isSupported })),
    on(platformActions.connectionChanged, (state, { online }): PlatformState => ({ ...state, online })),
    on(platformActions.versionReady, (state, { version }): PlatformState =>
        state.update.status === 'switching' ? state : { ...state, update: { status: 'available', version } },
    ),
    // QA 2026-12-06 BUG 3 (spec Edge Cases: never an intermediate version): the version the notice offers is no
    // longer the one the server serves — a release withdrawn, or replaced by one the device already holds.
    on(platformActions.versionServed, (state, { version }): PlatformState =>
        state.update.status === 'available' && state.update.version !== version
            ? { ...state, update: { status: 'current' } }
            : state,
    ),
    on(platformActions.versionAlreadyDismissed, (state, { version }): PlatformState =>
        state.update.status === 'switching' ? state : { ...state, update: { status: 'dismissed', version } },
    ),
    on(platformActions.noticeDismissed, (state): PlatformState =>
        state.update.status === 'available'
            ? { ...state, update: { status: 'dismissed', version: state.update.version } }
            : state,
    ),
    on(platformActions.noticeDismissedElsewhere, (state, { version }): PlatformState =>
        state.update.status === 'available' && state.update.version === version
            ? { ...state, update: { status: 'dismissed', version } }
            : state,
    ),
    on(platformActions.reloadClicked, (state): PlatformState =>
        state.update.status === 'available' ? { ...state, update: { status: 'switching', reason: 'reload' } } : state,
    ),
    on(platformActions.switchRequested, (state, { reason }): PlatformState =>
        state.update.status === 'switching' ? state : { ...state, update: { status: 'switching', reason } },
    ),
);
