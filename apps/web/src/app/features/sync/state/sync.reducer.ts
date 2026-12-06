import { createFeature, createReducer, on } from '@ngrx/store';

import { accountActions } from '../../account';
import { OutboxCount, SyncError, SyncMeta, SyncPhase } from '../data/sync.models';
import { SyncRecord } from '../data/sync.schemas';

import { syncActions } from './sync.actions';

export const SYNC_FEATURE_KEY = 'sync';

/** Sync's state (plan «State»): serialisable only (ADR-0002). */
export interface SyncState {
    /** The account the device copy belongs to (FR-018); `null` = a copy without an account. */
    readonly owner: string | null;
    /** The account signed in on this page — whose copy a sign-out removes (plan «Session reconcile»). */
    readonly sessionAccountId: string | null;
    /** The device copy holds every record up to this `seq` (FR-009). */
    readonly cursor: number;
    /** Queued changes of the owner, held ones included (FR-022). */
    readonly pending: number;
    /** Queued changes waiting for the quota (FR-027). */
    readonly held: number;
    /**
     * Records from the account this tab has not shown yet: the user's action has not ended (FR-010).
     * Stored at once for the other tabs (`inboxStored`, changed 2026-12-04), shown by `inboxApplied`.
     */
    readonly inbox: readonly SyncRecord[];
    /** The cursor of the last page in the inbox not stored yet; storing or applying it moves `cursor` there. */
    readonly inboxCursor: number | null;
    /** What the browser last said about the network (FR-015, FR-020). */
    readonly online: boolean;
    readonly lastSuccessAt: number | null;
    readonly phase: SyncPhase;
}

export const initialSyncState: SyncState = {
    owner: null,
    sessionAccountId: null,
    cursor: 0,
    pending: 0,
    held: 0,
    inbox: [],
    inboxCursor: null,
    online: true,
    lastSuccessAt: null,
    phase: { status: 'off' },
};

const OFF: SyncPhase = { status: 'off' };
const SENDING: SyncPhase = { status: 'sending' };
const OFFLINE: SyncPhase = { status: 'waiting', reason: 'offline' };
const SESSION_EXPIRED: SyncPhase = { status: 'failed', reason: 'session-expired', retryAt: null };

/** Failures a lost connection does not explain: the user has to act (FR-020). */
function needsTheUser(phase: SyncPhase): boolean {
    return phase.status === 'failed' && phase.reason !== 'unavailable';
}

/** Work is about to start (adopt, combine done, reconnect): sending, or waiting for the network. */
function active(state: SyncState): SyncPhase {
    return state.online ? SENDING : OFFLINE;
}

/**
 * Nothing in flight: what the outbox and the network say (FR-020, FR-027) —
 * changes not yet sent are "sending" (a push follows within `pushDelayMs`),
 * held ones alone are "waiting — over the quota".
 */
function settled(state: SyncState): SyncPhase {
    if (state.owner === null) return OFF;
    if (!state.online) return OFFLINE;
    if (state.pending > state.held) return SENDING;
    if (state.held > 0) return { status: 'waiting', reason: 'quota' };
    return { status: 'up-to-date' };
}

/**
 * FR-020: a full browser storage stays in view while sync goes on, until the
 * page closes or the copy changes hands — only a failure that asks the user
 * to act (sign in, reload) takes its place.
 */
function keepingStorageFull(state: SyncState, next: SyncPhase): SyncPhase {
    const isStorageFull = state.phase.status === 'failed' && state.phase.reason === 'storage-full';
    return isStorageFull && !needsTheUser(next) ? state.phase : next;
}

/**
 * FR-020 (QA 2026-12-05 BUG 3; changed 2026-12-05, QA re-test 2 BUG 2): a push that failed — refused for now
 * (a throttle, the service out of reach) and waiting for its retry, or stopped until the user acts — while
 * changes are still to send. A pull meanwhile is no attempt of the push: the state keeps the push's failure
 * until the push starts again, never "Sending…" with nothing being sent.
 */
function isPushHeldUp(state: SyncState): boolean {
    return state.phase.status === 'failed' && state.pending > state.held;
}

function failed(error: SyncError, retryAt: number | null): SyncPhase {
    switch (error.kind) {
        case 'offline':
            return OFFLINE;
        case 'cursor-ahead':
            return SENDING;
        case 'failed':
            return { status: 'failed', reason: error.reason, retryAt };
    }
}

/** The state a stored meta stands for (start-up, another tab's write). */
function fromMeta(meta: SyncMeta): SyncPhase {
    if (meta.phase === 'combining') return { status: 'combining' };
    if (meta.owner === null) return meta.hidden ? SESSION_EXPIRED : OFF;
    return meta.status.status === 'off' ? SENDING : meta.status;
}

function withOutbox(state: SyncState, outbox: OutboxCount): SyncState {
    const next = { ...state, pending: outbox.pending, held: outbox.held };
    // Only a settled state follows the counts; work in flight or a failure keeps its word.
    const isSettled = state.phase.status === 'up-to-date' || state.phase.status === 'waiting';
    return isSettled && state.owner !== null ? { ...next, phase: settled(next) } : next;
}

/** The account's copy left this device: nothing of it stays in sync's state. */
/** FR-017: the copy on the device waits for its owner to sign in again. */
function isSessionExpired(phase: SyncPhase): boolean {
    return phase.status === 'failed' && phase.reason === 'session-expired';
}

function withoutOwner(state: SyncState): SyncState {
    return { ...initialSyncState, sessionAccountId: state.sessionAccountId, online: state.online };
}

export const syncFeature = createFeature({
    name: SYNC_FEATURE_KEY,
    reducer: createReducer<SyncState>(
        initialSyncState,

        on(syncActions.started, (state, { meta, outbox }): SyncState => {
            const phase = meta ? fromMeta(meta) : OFF;
            // PWA FR-022 (QA 2026-12-06 BUG 4): the connection was known before the meta — a start offline says
            // so, as a connection lost later would; a failure the user must act on stays.
            const isOfflineNow =
                !state.online &&
                meta !== null &&
                meta.owner !== null &&
                phase.status !== 'combining' &&
                !needsTheUser(phase);
            return {
                ...state,
                owner: meta?.owner ?? null,
                cursor: meta?.cursor ?? 0,
                lastSuccessAt: meta?.lastSuccessAt ?? null,
                pending: outbox.pending,
                held: outbox.held,
                phase: isOfflineNow ? OFFLINE : phase,
            };
        }),

        on(
            accountActions.sessionConfirmed,
            accountActions.signInSucceeded,
            accountActions.signUpSucceeded,
            (state, { account }): SyncState => ({ ...state, sessionAccountId: account.id }),
        ),

        // FR-017 (changed 2026-12-04): nothing of the hidden copy is the device's now — no owner, no
        // cursor, no inbox; the count of its waiting changes stays, and the user is asked to sign in.
        on(syncActions.copyHidden, (state, { outbox }): SyncState => ({
            ...withoutOwner(state),
            pending: outbox.pending,
            held: outbox.held,
            lastSuccessAt: state.lastSuccessAt,
            phase: SESSION_EXPIRED,
        })),
        on(syncActions.copyRestored, (state, { meta, outbox }): SyncState => ({
            ...state,
            owner: meta.owner,
            cursor: meta.cursor,
            lastSuccessAt: meta.lastSuccessAt,
            pending: outbox.pending,
            held: outbox.held,
            inbox: [],
            inboxCursor: null,
            phase: active(state),
        })),

        on(syncActions.ownerAdopted, (state, { accountId }): SyncState => ({
            ...state,
            owner: accountId,
            sessionAccountId: accountId,
            cursor: 0,
            inbox: [],
            inboxCursor: null,
            phase: active(state),
        })),

        on(syncActions.combineStarted, (state): SyncState => ({ ...state, phase: { status: 'combining' } })),
        on(syncActions.combineFinished, (state, { owner, cursor, outbox }): SyncState => ({
            ...state,
            owner,
            sessionAccountId: owner,
            cursor,
            pending: outbox.pending,
            held: outbox.held,
            inbox: [],
            inboxCursor: null,
            phase: active(state),
        })),
        on(syncActions.combineFailed, (state, { error }): SyncState => ({ ...state, phase: failed(error, null) })),

        on(syncActions.changesQueued, syncActions.outboxChanged, (state, { outbox }): SyncState =>
            withOutbox(state, outbox),
        ),

        on(syncActions.pushStarted, (state): SyncState =>
            state.owner === null ? state : { ...state, phase: keepingStorageFull(state, SENDING) },
        ),
        on(syncActions.pullStarted, (state): SyncState =>
            state.owner === null || isPushHeldUp(state)
                ? state
                : { ...state, phase: keepingStorageFull(state, SENDING) },
        ),
        on(syncActions.pushSucceeded, (state, { results, at, outbox }): SyncState => {
            // A clear is answered without a record; its tombstones arrive with the pull (owner, 2026-12-04).
            const answered = results.flatMap(result =>
                result.outcome === 'over-quota' || result.record === undefined ? [] : [result.record],
            );
            // A pull follows every push (plan «Effects»), so the state stays at sending.
            return {
                ...state,
                inbox: [...state.inbox, ...answered],
                pending: outbox.pending,
                held: outbox.held,
                lastSuccessAt: at,
                phase: state.owner === null ? state.phase : keepingStorageFull(state, SENDING),
            };
        }),
        // FR-015 (changed 2026-12-05): the refused changes left the outbox; the rest of the batch, then a pull, follow.
        on(syncActions.changesRefused, (state, { outbox }): SyncState => ({
            ...state,
            pending: outbox.pending,
            held: outbox.held,
            phase: state.owner === null ? state.phase : keepingStorageFull(state, SENDING),
        })),
        on(syncActions.pushFailed, (state, { error, retryAt }): SyncState =>
            state.owner === null ? state : { ...state, phase: keepingStorageFull(state, failed(error, retryAt)) },
        ),

        on(syncActions.pageReceived, (state, { records, cursor, hasMore, at }): SyncState => {
            const next = { ...state, inbox: [...state.inbox, ...records], inboxCursor: cursor };
            const phase = isPushHeldUp(state) ? state.phase : hasMore ? SENDING : settled(next);
            return hasMore
                ? { ...next, phase: keepingStorageFull(state, phase) }
                : { ...next, lastSuccessAt: at, phase: keepingStorageFull(state, phase) };
        }),
        // FR-010 (changed 2026-12-04): stored, not shown — the records stay in the inbox until the action ends.
        on(syncActions.inboxStored, (state, { cursor }): SyncState => ({ ...state, cursor, inboxCursor: null })),
        on(syncActions.inboxApplied, (state, { cursor }): SyncState => ({
            ...state,
            cursor,
            inbox: [],
            inboxCursor: null,
        })),
        on(syncActions.pullFailed, (state, { error, retryAt }): SyncState => {
            if (state.owner === null) return state;
            if (error.kind === 'cursor-ahead') {
                // A pull again from 0 is no attempt of a push that failed: its failure stays in view (T505).
                const phase = isPushHeldUp(state) ? state.phase : keepingStorageFull(state, SENDING);
                return { ...state, cursor: 0, inbox: [], inboxCursor: null, phase };
            }
            return { ...state, phase: keepingStorageFull(state, failed(error, retryAt)) };
        }),

        on(syncActions.connectivityChanged, (state, { online }): SyncState => {
            const next = { ...state, online };
            if (state.owner === null || needsTheUser(state.phase) || state.phase.status === 'combining') return next;
            if (!online) return { ...next, phase: OFFLINE };
            const wasOffline = state.phase.status === 'waiting' && state.phase.reason === 'offline';
            return wasOffline ? { ...next, phase: SENDING } : next;
        }),

        // FR-020: said while the device holds an account's copy — its own, or one set aside (FR-017).
        on(syncActions.storageRefused, (state): SyncState =>
            state.owner === null && !isSessionExpired(state.phase)
                ? state
                : { ...state, phase: { status: 'failed', reason: 'storage-full', retryAt: null } },
        ),

        on(syncActions.deviceCopyRemoved, syncActions.ownerReleased, (state): SyncState => withoutOwner(state)),

        // FR-019, FR-021: another tab removed the meta — the copy left the device, or its owner let it go.
        on(syncActions.metaChangedElsewhere, (state, { meta }): SyncState =>
            meta === null
                ? withoutOwner(state)
                : {
                      ...state,
                      owner: meta.owner,
                      cursor: meta.cursor,
                      lastSuccessAt: meta.lastSuccessAt,
                      phase: fromMeta(meta),
                  },
        ),
    ),
});

export const syncReducer = syncFeature.reducer;
