import { createSelector } from '@ngrx/store';

import { selectIsSubmitting } from '../../account';
import { selectGestureActive, selectViewerOpen } from '../../annotations';
import { selectSuggestionsInUse } from '../../search';
import { selectInboxWaiting, selectIsIndicatorShown } from '../../sync';

import { initialPlatformState, PlatformState } from './platform.reducer';

export const PLATFORM_FEATURE_KEY = 'platform';

function isPlatformState(value: unknown): value is PlatformState {
    return typeof value === 'object' && value !== null && 'update' in value && 'online' in value;
}

/**
 * The shell renders the indicator and the notice before the lazy parent registers this domain: a root
 * state without it reads as the initial state — no feature-selector warning, no crash.
 */
const selectPlatformState = (state: object): PlatformState => {
    const platform: unknown = Reflect.get(state, PLATFORM_FEATURE_KEY);
    return isPlatformState(platform) ? platform : initialPlatformState;
};

export const selectIsOnline = createSelector(selectPlatformState, state => state.online);

export const selectUpdateState = createSelector(selectPlatformState, state => state.update);

/** FR-019: offline, and sync shows nothing — signed in, sync's "Waiting — offline" is the only indicator. */
export const selectIsOfflineIndicatorShown = createSelector(
    selectIsOnline,
    selectIsIndicatorShown,
    (isOnline, isSyncShown): boolean => !isOnline && !isSyncShown,
);

export type UpdateNotice = { readonly kind: 'available' } | { readonly kind: 'switching' };

/** FR-014, FR-020: what the notice shows; nothing without the worker, for `current` or `dismissed`. */
export const selectUpdateNotice = createSelector(selectPlatformState, (state): UpdateNotice | null => {
    if (!state.isSupported) return null;
    switch (state.update.status) {
        case 'available':
            return { kind: 'available' };
        case 'switching':
            return { kind: 'switching' };
        default:
            return null;
    }
});

/**
 * FR-015: a new version is never applied while a polygon is drawn, moved or rotated, a suggestion list is
 * open and in use (changed 2026-12-06), the viewer is open (QA 2026-12-06 SPEC-GAP), an account form is
 * being submitted, or account records wait for the user. Read through each
 * domain's index; the effect that uses it runs in the lazy parent, where those states are registered.
 */
export const selectUpdateBlocked = createSelector(
    selectGestureActive,
    selectSuggestionsInUse,
    selectIsSubmitting,
    selectInboxWaiting,
    selectViewerOpen,
    (gesture, suggestions, submitting, inbox, viewer): boolean =>
        gesture || suggestions || submitting || inbox || viewer,
);
