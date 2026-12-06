import { createSelector, MemoizedSelector } from '@ngrx/store';

import { selectSession } from '../../account';
import { selectGestureActive, selectPersistable, selectStoredAnnotations } from '../../annotations';
import { selectAllEntries, selectStoredEntries, selectSuggestionsOpen } from '../../search';
import type { ShownCopy } from '../data/device-copy';
import { SYNC_MESSAGES } from '../data/sync-messages';
import { SyncPhase, TrackedSnapshot } from '../data/sync.models';

import { SYNC_FEATURE_KEY, syncFeature, SyncState } from './sync.reducer';

export const {
    selectSyncState,
    selectOwner,
    selectSessionAccountId,
    selectCursor,
    selectPending,
    selectHeld,
    selectInbox,
    selectInboxCursor,
    selectOnline,
    selectLastSuccessAt,
    selectPhase,
} = syncFeature;

/** What the user acts on when sync stopped (FR-017, FR-026). */
export type SyncAction = 'sign-in' | 'reload';

/** Everything the sync indicator renders (plan «UI states», FR-020, SC-008). */
export interface SyncView {
    readonly status: SyncPhase['status'];
    /** `off`: the indicator is not rendered. */
    readonly isVisible: boolean;
    /** `combining`, `sending`: a spinner. */
    readonly isBusy: boolean;
    /** The state in words, announced politely when it changes. */
    readonly label: string;
    /** The panel's explanation, when there is more to say than the label. */
    readonly detail: string | null;
    readonly action: SyncAction | null;
    readonly actionLabel: string | null;
    readonly pending: number;
    readonly lastSuccessAt: number | null;
}

/** What the indicator shows for a phase (plan «UI states», FR-020, SC-008). */
export function toSyncView(phase: SyncPhase, pending: number, held: number, lastSuccessAt: number | null): SyncView {
    const base = {
        status: phase.status,
        isVisible: phase.status !== 'off',
        isBusy: phase.status === 'combining' || phase.status === 'sending',
        detail: null,
        action: null,
        actionLabel: null,
        pending,
        lastSuccessAt,
    };
    switch (phase.status) {
        case 'off':
            return { ...base, label: SYNC_MESSAGES.off };
        case 'combining':
            return { ...base, label: SYNC_MESSAGES.sending, detail: SYNC_MESSAGES.combiningDetail };
        case 'sending':
            return { ...base, label: SYNC_MESSAGES.sending };
        case 'up-to-date':
            return { ...base, label: SYNC_MESSAGES.upToDate };
        case 'waiting':
            return phase.reason === 'offline'
                ? { ...base, label: SYNC_MESSAGES.waitingOffline, detail: SYNC_MESSAGES.offlineDetail(pending) }
                : { ...base, label: SYNC_MESSAGES.waitingQuota, detail: SYNC_MESSAGES.quotaDetail(held) };
        case 'failed': {
            const words = SYNC_MESSAGES.failures[phase.reason];
            const action = actionFor(phase.reason);
            return { ...base, label: words.label, detail: words.detail, action, actionLabel: actionLabel(action) };
        }
    }
}

export const selectSyncView = createSelector(selectPhase, selectPending, selectHeld, selectLastSuccessAt, toSyncView);

const OFF_VIEW = toSyncView({ status: 'off' }, 0, 0, null);

function isSyncState(value: unknown): value is SyncState {
    return typeof value === 'object' && value !== null && 'phase' in value && 'pending' in value;
}

/**
 * The indicator's view from the root state (FR-020): the header renders
 * before the lazy route registers sync, so a state without sync reads as
 * off — no feature-selector warning, no crash.
 */
const selectSyncOrNull = (state: object): SyncState | null => {
    const sync: unknown = Reflect.get(state, SYNC_FEATURE_KEY);
    return isSyncState(sync) ? sync : null;
};

export const selectIndicatorView = createSelector(selectSyncOrNull, (sync): SyncView =>
    sync ? toSyncView(sync.phase, sync.pending, sync.held, sync.lastSuccessAt) : OFF_VIEW,
);

/** PWA FR-019: sync shows a state — signed in, its "Waiting — offline" is the only offline indicator. */
export const selectIsIndicatorShown = createSelector(selectIndicatorView, view => view.isVisible);

/** PWA FR-015: records from the account wait for the user to be idle; an update waits for them too. */
export const selectInboxWaiting = createSelector(selectSyncOrNull, sync => sync !== null && sync.inbox.length > 0);

function actionFor(reason: Extract<SyncPhase, { status: 'failed' }>['reason']): SyncAction | null {
    switch (reason) {
        case 'session-expired':
            return 'sign-in';
        case 'unavailable':
        case 'storage-full':
            return null;
        case 'reload-required':
        case 'unreadable':
        case 'rejected':
            return 'reload';
    }
}

function actionLabel(action: SyncAction | null): string | null {
    if (action === null) return null;
    return action === 'sign-in' ? SYNC_MESSAGES.signInAgain : SYNC_MESSAGES.reload;
}

/** FR-022: what a sign-out now would lose — every queued change of the owner, held ones included. */
export const selectPendingChanges = selectPending;

/**
 * FR-010 (plan «Applying remote records»): the user is in the middle of
 * something — a gesture on the canvas or the suggestions open — and incoming
 * records wait. The two selectors come from the annotations and search
 * domains' entries, so sync never reads their state shapes.
 */
export function selectUserBusy<State extends object>(
    gestureActive: (state: State) => boolean,
    suggestionsOpen: (state: State) => boolean,
): MemoizedSelector<State, boolean> {
    return createSelector(gestureActive, suggestionsOpen, (gesture, suggestions) => gesture || suggestions);
}

/** FR-010: the gate of the two tier 1 domains — a gesture on the canvas or the suggestions open. */
export const selectIsUserBusy = selectUserBusy(selectGestureActive, selectSuggestionsOpen);

/** FR-008 (plan «Tracking»): what sync keeps in step — memoised, so an unrelated action costs a reference check. */
export const selectTrackedSnapshot = createSelector(
    selectAllEntries,
    selectPersistable,
    (phrases, annotations): TrackedSnapshot => ({
        phrases,
        images: annotations.images,
        polygons: annotations.polygons,
    }),
);

/**
 * FR-017: what the two stores hold, as their storages write it — kept when the copy is hidden. Records held
 * back from the display (FR-010) are in it: they are the copy's, and its cursor is past them.
 */
export const selectShownCopy = createSelector(
    selectStoredEntries,
    selectStoredAnnotations,
    (phrases, annotations): ShownCopy => ({ phrases, annotations }),
);

/** The account signed in on this page, if any (FR-017, FR-018, FR-022). */
export const selectSignedInAccountId = createSelector(selectSession, (session): string | null =>
    session.status === 'signed-in' ? session.account.id : null,
);

/** FR-017, FR-018: the device copy belongs to the account signed in on this page — only then it syncs. */
export const selectCanSync = createSelector(
    selectOwner,
    selectSignedInAccountId,
    (owner, signedIn) => owner !== null && owner === signedIn,
);

/** What `track` needs per action: the snapshot, whose changes they are, and the cursor their author had. */
export const selectTracking = createSelector(
    selectTrackedSnapshot,
    selectOwner,
    selectCursor,
    (snapshot, owner, cursor) => ({ snapshot, owner, cursor }),
);

/** What `applyInbox` needs: the records, where applying them moves the cursor, and the gate (FR-010). */
export const selectInboxView = createSelector(
    selectInbox,
    selectInboxCursor,
    selectCursor,
    selectOwner,
    selectIsUserBusy,
    (inbox, inboxCursor, cursor, owner, isBusy) => ({ inbox, cursor: inboxCursor ?? cursor, owner, isBusy }),
);

/**
 * FR-022: what a sign-out of the owner would lose now. PWA FR-024 (QA 2026-12-06 BUG 1): after a start
 * that could not reach the account (offline, the session unavailable), the copy on the device is still the
 * owner's — its waiting changes are warned about as well.
 */
export const selectSignOutView = createSelector(
    selectPending,
    selectCanSync,
    selectOwner,
    selectSession,
    (pending, canSync, owner, session) => ({
        pending,
        isOwnersCopy: canSync || (owner !== null && session.status === 'unavailable'),
    }),
);
