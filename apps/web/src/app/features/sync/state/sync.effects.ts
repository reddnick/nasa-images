import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Action, Store } from '@ngrx/store';
import {
    catchError,
    concat,
    debounceTime,
    defer,
    distinctUntilChanged,
    EMPTY,
    filter,
    finalize,
    from,
    map,
    merge,
    mergeMap,
    Observable,
    of,
    OperatorFunction,
    switchMap,
    take,
    tap,
    timer,
} from 'rxjs';

import { SYNC_CONFIG, SyncConfig } from '../../../core/config/sync-config.token';
import { toAppError } from '../../../core/error/app-error';
import { NETWORK_ONLINE } from '../../../core/lifecycle/online.token';
import { PAGE_RETURN } from '../../../core/lifecycle/page-return.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';
import { annotationsActions } from '../../annotations';
import { historyActions } from '../../search';
import { applyRemote } from '../data/apply-remote';
import { backoff, SyncAttempts } from '../data/backoff';
import { diffSnapshots } from '../data/diff';
import { nextBatch, outboxCount, pendingItemKeys, toOutboxEntries } from '../data/outbox';
import { ChangeIds, SyncClock } from '../data/sync-clock';
import { isRetryable, toSyncFailure } from '../data/sync-errors';
import { SyncLeader } from '../data/sync-leader';
import { SyncStorage } from '../data/sync-storage';
import { SyncApi } from '../data/sync.api';
import { OutboxEntry, SyncError, SyncMeta, TrackedCause, TrackedSnapshot } from '../data/sync.models';
import { ChangeResult } from '../data/sync.schemas';

import { syncActions } from './sync.actions';
import { SyncState } from './sync.reducer';
import { selectCanSync, selectInboxView, selectOwner, selectSyncState, selectTracking } from './sync.selectors';

/** Other tabs answer or queue changes in bursts (a push acknowledges up to 100): they are counted once. */
export const OTHER_TABS_SETTLE_MS = 100;

const CHANGE: TrackedCause = { kind: 'change' };
const UNTRACKED: TrackedCause = { kind: 'untracked' };
const HISTORY_CLEARED: TrackedCause = { kind: 'history-cleared' };

/** What came from the account or another tab is never sent back (FR-008, plan «Tracking»). */
const UNTRACKED_TYPES: ReadonlySet<string> = new Set([
    historyActions.hydrated.type,
    historyActions.remoteApplied.type,
    annotationsActions.hydrated.type,
    annotationsActions.remoteApplied.type,
]);

function isImageCleared(action: Action): action is ReturnType<typeof annotationsActions.imageCleared> {
    return action.type === annotationsActions.imageCleared.type;
}

/** How tracking reads an action: a removal of everything is one change (plan «Tracking»). */
export function causeOf(action: Action): TrackedCause {
    if (UNTRACKED_TYPES.has(action.type)) return UNTRACKED;
    if (action.type === historyActions.cleared.type) return HISTORY_CLEARED;
    if (isImageCleared(action)) return { kind: 'image-cleared', imageId: action.imageId };
    return CHANGE;
}

/**
 * Runs `work` for a trigger; a trigger while it runs is not lost and not
 * doubled — it runs once more when the current run ends (plan «Effects»:
 * `exhaustMap` with one re-run).
 */
export function runOnceMore<T, R>(work: () => Observable<R>): OperatorFunction<T, R> {
    return source =>
        defer(() => {
            let isRunning = false;
            let isAskedAgain = false;
            const run = (): Observable<R> =>
                concat(
                    work(),
                    defer(() => {
                        if (!isAskedAgain) return EMPTY;
                        isAskedAgain = false;
                        return run();
                    }),
                );
            return source.pipe(
                mergeMap(() => {
                    if (isRunning) {
                        isAskedAgain = true;
                        return EMPTY;
                    }
                    isRunning = true;
                    return run().pipe(
                        finalize(() => {
                            isRunning = false;
                            isAskedAgain = false;
                        }),
                    );
                }),
            );
        });
}

/** The current state of sync, read once (the store replays it synchronously). */
function current(store: Store): Observable<SyncState> {
    return store.select(selectSyncState).pipe(take(1));
}

/**
 * FR-017, FR-018, FR-019: a tab pushes and pulls only when its copy belongs
 * to the account signed in on it, and only if it leads. The lock is asked
 * for on the first such trigger, so a signed-out tab never competes.
 */
function whenLeading<T>(store: Store, leader: SyncLeader): OperatorFunction<T, T> {
    return source =>
        source.pipe(
            concatLatestFrom(() => store.select(selectCanSync)),
            filter(([, canSync]) => canSync),
            concatLatestFrom(() => leader.isLeader$),
            filter(([, isLeader]) => isLeader),
            map(([[trigger]]) => trigger),
        );
}

/**
 * FR-009, FR-017, FR-019: the moment this tab can sync — the app opened with
 * the owner signed in, the owner signed in again, the leading tab closed —
 * it pushes what waits and pulls.
 */
function becameReady(store: Store, leader: SyncLeader): Observable<void> {
    return store.select(selectCanSync).pipe(
        distinctUntilChanged(),
        switchMap(canSync =>
            canSync
                ? leader.isLeader$.pipe(
                      filter(isLeader => isLeader),
                      take(1),
                      map((): void => undefined),
                  )
                : EMPTY,
        ),
    );
}

/** A failed request: what it means for sync, and when the back-off tries again (FR-016). */
function failure(
    error: unknown,
    attempts: SyncAttempts,
    config: SyncConfig,
    logger: AppLogger,
    what: string,
): { error: SyncError; retryAt: number | null } {
    const appError = toAppError(error);
    const mapped = toSyncFailure(appError);
    logger.warn(`Sync ${what} failed`, { error: describeError(appError), outcome: mapped });
    const retryAt = isRetryable(mapped) ? Date.now() + backoff(attempts.failed(), config) : null;
    return { error: mapped, retryAt };
}

const isOnline = (action: ReturnType<typeof syncActions.connectivityChanged>): boolean => action.online;

/**
 * FR-015, FR-005: the stored meta and outbox are read once, when sync starts
 * — and a combine a reload interrupted is finished from its staged copy
 * (T423). Deferred, so storage is read on subscription.
 */
const start = createEffect(
    (storage: SyncStorage = inject(SyncStorage)) => {
        return defer(() => {
            const meta = storage.loadMeta();
            const outbox = outboxCount(storage.loadOutbox(), meta?.owner ?? null);
            return of(syncActions.started({ meta, outbox }));
        });
    },
    { functional: true },
);

/**
 * FR-001, FR-008, FR-013 (plan «Tracking»): every action is compared with
 * the stores before it — references only — and what the user changed is
 * queued for the owner, each change under a key of its own (FR-015). Without
 * an owner nothing is recorded; what came from the account or another tab
 * only moves the baseline.
 */
const track = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        storage: SyncStorage = inject(SyncStorage),
        clock: SyncClock = inject(SyncClock),
        ids: ChangeIds = inject(ChangeIds),
    ) => {
        return defer(() => {
            let previous: TrackedSnapshot | null = null;
            store
                .select(selectTracking)
                .pipe(take(1))
                .subscribe(({ snapshot }) => (previous = snapshot));
            return actions$.pipe(
                concatLatestFrom(() => store.select(selectTracking)),
                mergeMap(([action, { snapshot, owner, cursor }]) => {
                    const before = previous;
                    previous = snapshot;
                    if (before === null || before === snapshot || owner === null) return EMPTY;
                    const changes = diffSnapshots(before, snapshot, causeOf(action));
                    if (changes.length === 0) return EMPTY;
                    const madeAt = clock.now();
                    const entries = toOutboxEntries(changes, {
                        accountId: owner,
                        baseCursor: cursor,
                        nextId: () => ids.next(),
                        madeAt: () => madeAt,
                    });
                    for (const entry of entries) storage.putEntry(entry);
                    return of(syncActions.changesQueued({ outbox: outboxCount(storage.loadOutbox(), owner) }));
                }),
            );
        });
    },
    { functional: true },
);

/**
 * FR-008, FR-009, FR-015, FR-016, FR-027 (plan «Effects» push): the leader
 * sends the owner's queued changes in batches — a burst within `pushDelayMs`
 * of a change, at once when asked, on reconnection, on return to the page —
 * and pulls after. Acknowledged changes leave the outbox; refused ones
 * (`over-quota`) wait, held. Answered records go to the inbox (reducer).
 */
const push = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        api: SyncApi = inject(SyncApi),
        storage: SyncStorage = inject(SyncStorage),
        leader: SyncLeader = inject(SyncLeader),
        config: SyncConfig = inject(SYNC_CONFIG),
        clock: SyncClock = inject(SyncClock),
        attempts: SyncAttempts = inject(SyncAttempts),
        pageReturn$: Observable<void> = inject(PAGE_RETURN),
        logger: AppLogger = inject(AppLogger),
    ) => {
        const pushRest = (owner: string): Observable<Action> =>
            defer(() => {
                const { batch, stale } = nextBatch(storage.loadOutbox(), owner, config.pushBatchSize);
                storage.removeEntries(stale.map(entry => entry.change.id));
                if (batch.length === 0) {
                    const outbox = outboxCount(storage.loadOutbox(), owner);
                    return stale.length > 0 ? of(syncActions.outboxChanged({ outbox })) : EMPTY;
                }
                return concat(
                    of(syncActions.pushStarted()),
                    api
                        .push(
                            batch.map(entry => entry.change),
                            clock.now(),
                        )
                        .pipe(
                            mergeMap(result => {
                                attempts.succeeded();
                                const hasProgressed = settle(batch, result.results, storage);
                                const outbox = outboxCount(storage.loadOutbox(), owner);
                                const succeeded = syncActions.pushSucceeded({
                                    results: result.results,
                                    trimmed: result.trimmed,
                                    quota: result.quota,
                                    at: Date.now(),
                                    outbox,
                                });
                                const more = nextBatch(storage.loadOutbox(), owner, config.pushBatchSize).batch;
                                const next =
                                    hasProgressed && more.length > 0
                                        ? pushRest(owner)
                                        : of(syncActions.pullRequested());
                                return concat(of(succeeded), next);
                            }),
                            catchError((error: unknown) =>
                                of(syncActions.pushFailed(failure(error, attempts, config, logger, 'push'))),
                            ),
                        ),
                );
            });

        const soon$ = actions$.pipe(
            ofType(syncActions.changesQueued, syncActions.outboxChanged),
            debounceTime(config.pushDelayMs),
        );
        const now$ = merge(
            actions$.pipe(ofType(syncActions.syncRequested, syncActions.combineFinished)),
            actions$.pipe(ofType(syncActions.connectivityChanged), filter(isOnline)),
            pageReturn$,
            becameReady(store, leader),
        );
        return merge(soon$, now$).pipe(
            whenLeading(store, leader),
            runOnceMore(() =>
                current(store).pipe(mergeMap(state => (state.owner === null ? EMPTY : pushRest(state.owner)))),
            ),
        );
    },
    { functional: true },
);

/**
 * The account answered a batch: answered changes leave the outbox, refused
 * ones wait for the quota (FR-027). `false` when nothing of the batch was
 * answered — the push stops there instead of sending it again at once.
 */
function settle(batch: readonly OutboxEntry[], results: readonly ChangeResult[], storage: SyncStorage): boolean {
    const byId = new Map(batch.map(entry => [entry.change.id, entry]));
    const answered: string[] = [];
    let hasProgressed = false;
    for (const result of results) {
        const entry = byId.get(result.id);
        if (!entry) continue;
        hasProgressed = true;
        if (result.outcome === 'over-quota') storage.putEntry({ ...entry, held: true });
        else answered.push(result.id);
    }
    storage.removeEntries(answered);
    return hasProgressed;
}

/**
 * FR-009, FR-026 (plan «Effects» pull): the leader fetches every record
 * changed since its cursor — when the app opens (reconcile asks), on return
 * to the page, on reconnection and after every push — page by page; each
 * page is validated by the api and waits in the inbox (FR-010).
 */
const pull = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        api: SyncApi = inject(SyncApi),
        leader: SyncLeader = inject(SyncLeader),
        config: SyncConfig = inject(SYNC_CONFIG),
        attempts: SyncAttempts = inject(SyncAttempts),
        pageReturn$: Observable<void> = inject(PAGE_RETURN),
        logger: AppLogger = inject(AppLogger),
    ) => {
        const pullFrom = (since: number): Observable<Action> =>
            concat(
                of(syncActions.pullStarted()),
                api.pull(since, config.pullPageSize).pipe(
                    mergeMap(page => {
                        attempts.succeeded();
                        const received = syncActions.pageReceived({
                            records: page.records,
                            cursor: page.cursor,
                            hasMore: page.hasMore,
                            quota: page.quota,
                            at: Date.now(),
                        });
                        return concat(of(received), page.hasMore ? pullFrom(page.cursor) : EMPTY);
                    }),
                    catchError((error: unknown) =>
                        of(syncActions.pullFailed(failure(error, attempts, config, logger, 'pull'))),
                    ),
                ),
            );

        const triggers$ = merge(
            actions$.pipe(ofType(syncActions.syncRequested, syncActions.pullRequested, syncActions.ownerAdopted)),
            actions$.pipe(ofType(syncActions.connectivityChanged), filter(isOnline)),
            // The account is behind the cursor (a restored backup): everything again, from 0 (reducer).
            actions$.pipe(
                ofType(syncActions.pullFailed),
                filter(({ error }) => error.kind === 'cursor-ahead'),
            ),
            pageReturn$,
            becameReady(store, leader),
        );
        return triggers$.pipe(
            whenLeading(store, leader),
            runOnceMore(() =>
                current(store).pipe(
                    mergeMap(state => (state.owner === null ? EMPTY : pullFrom(state.inboxCursor ?? state.cursor))),
                ),
            ),
        );
    },
    { functional: true },
);

/**
 * FR-009, FR-010, FR-011 (plan «Effects» applyInbox): records waiting in the
 * inbox reach the stores once the user is not in the middle of something —
 * the newest version of each item, except items with a change of this device
 * still waiting (the push decides those). A gesture's end is dispatched
 * before its fact, so this runs first and the user's action stays the newer.
 */
const applyInbox = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        storage: SyncStorage = inject(SyncStorage),
    ) => {
        return actions$.pipe(
            ofType(
                syncActions.pageReceived,
                syncActions.pushSucceeded,
                annotationsActions.gestureChanged,
                historyActions.suggestionsToggled,
            ),
            concatLatestFrom(() => store.select(selectInboxView)),
            filter(([, view]) => view.inbox.length > 0 && !view.isBusy && view.owner !== null),
            mergeMap(([, view]) => {
                const { history, annotations } = applyRemote(
                    view.inbox,
                    pendingItemKeys(storage.loadOutbox(), view.owner),
                );
                const actions: Action[] = [];
                if (history.upserts.length > 0 || history.removals.length > 0) {
                    actions.push(historyActions.remoteApplied(history));
                }
                if (
                    annotations.images.length + annotations.polygons.length + annotations.removedPolygonIds.length >
                    0
                ) {
                    actions.push(annotationsActions.remoteApplied(annotations));
                }
                actions.push(syncActions.inboxApplied({ cursor: view.cursor }));
                return from(actions);
            }),
        );
    },
    { functional: true },
);

/**
 * FR-016: a failed push or pull that may succeed later is tried again when
 * its back-off is over; a success, a reconnection (which tries at once) or
 * the copy leaving the device cancels the wait.
 */
const retry = createEffect(
    (actions$: Actions = inject<Actions>(Actions), now: () => number = Date.now) => {
        const waits$ = actions$.pipe(
            ofType(syncActions.pushFailed, syncActions.pullFailed),
            map(({ retryAt }) => retryAt),
        );
        const cancels$ = actions$.pipe(
            ofType(
                syncActions.pushSucceeded,
                syncActions.pageReceived,
                syncActions.connectivityChanged,
                syncActions.deviceCopyRemoved,
                syncActions.ownerReleased,
            ),
            map(() => null),
        );
        return merge(waits$, cancels$).pipe(
            switchMap(retryAt =>
                retryAt === null
                    ? EMPTY
                    : timer(Math.max(0, retryAt - now())).pipe(map(() => syncActions.syncRequested())),
            ),
        );
    },
    { functional: true },
);

/**
 * FR-027: the account holds fewer annotated images than it may again — the
 * changes held for the quota are released and sent with the next push.
 */
const releaseHeld = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        storage: SyncStorage = inject(SyncStorage),
    ) => {
        return actions$.pipe(
            ofType(syncActions.pushSucceeded, syncActions.pageReceived),
            filter(({ quota }) => quota.annotatedImages < quota.limit),
            concatLatestFrom(() => store.select(selectSyncState)),
            filter(([, state]) => state.held > 0),
            map(([, state]) => state.owner),
            filter((owner): owner is string => owner !== null),
            map(owner => {
                for (const entry of storage.loadOutbox()) {
                    if (entry.accountId === owner && entry.held) storage.putEntry({ ...entry, held: false });
                }
                return syncActions.outboxChanged({ outbox: outboxCount(storage.loadOutbox(), owner) });
            }),
        );
    },
    { functional: true },
);

/** FR-015, FR-020: what the browser says about the network, as it changes. */
const connectivity = createEffect(
    (online$: Observable<boolean> = inject(NETWORK_ONLINE)) => {
        return online$.pipe(map(online => syncActions.connectivityChanged({ online })));
    },
    { functional: true },
);

/** The meta as the leader writes it: the state, and what only storage knows (the quota notice). */
function metaOf(state: SyncState, stored: SyncMeta | null): SyncMeta {
    return {
        version: 1,
        owner: state.owner,
        cursor: state.cursor,
        phase: 'ready',
        status: state.phase,
        lastSuccessAt: state.lastSuccessAt,
        quotaNoticeShown: stored?.quotaNoticeShown ?? false,
    };
}

/**
 * FR-018, FR-019, FR-020: the leader writes the owner, the cursor and the
 * state into the meta after every sync action, so a reload resumes from it
 * and every tab shows the same state. Not while combining (the meta holds
 * the staged copy then) and not without an owner (nothing to resume).
 */
const status = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        storage: SyncStorage = inject(SyncStorage),
        leader: SyncLeader = inject(SyncLeader),
    ) => {
        return actions$.pipe(
            filter(action => action.type.startsWith('[Sync]') && action.type !== syncActions.metaChangedElsewhere.type),
            concatLatestFrom(() => store.select(selectSyncState)),
            filter(([, state]) => state.owner !== null && state.phase.status !== 'combining'),
            concatLatestFrom(() => leader.isLeader$),
            filter(([, isLeader]) => isLeader),
            map(([[, state]]) => metaOf(state, storage.loadMeta())),
            distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
            tap(meta => storage.saveMeta(meta)),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * FR-019: another tab of the profile wrote the meta (the leader's state, a
 * sign-out) or queued or answered changes — this tab follows, within 1 s
 * (FR-020), and the leader pushes what a follower queued.
 */
const followOtherTabs = createEffect(
    (store: Store = inject<Store>(Store), storage: SyncStorage = inject(SyncStorage)) => {
        const meta$ = storage
            .metaChanges()
            .pipe(map(() => syncActions.metaChangedElsewhere({ meta: storage.loadMeta() })));
        const outbox$ = storage.outboxChanges().pipe(
            debounceTime(OTHER_TABS_SETTLE_MS),
            concatLatestFrom(() => store.select(selectOwner)),
            filter(([, owner]) => owner !== null),
            map(([, owner]) => syncActions.outboxChanged({ outbox: outboxCount(storage.loadOutbox(), owner) })),
        );
        return merge(meta$, outbox$);
    },
    { functional: true },
);

/**
 * The effects of sync (ADR-0002, plan «Effects»). `start` comes last: the
 * others subscribe first, so none of them misses `started`.
 */
export const syncEffects = {
    track,
    push,
    pull,
    applyInbox,
    retry,
    releaseHeld,
    connectivity,
    status,
    followOtherTabs,
    start,
};
