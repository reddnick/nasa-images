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
    exhaustMap,
    filter,
    finalize,
    from,
    ignoreElements,
    map,
    merge,
    mergeMap,
    NEVER,
    Observable,
    of,
    OperatorFunction,
    race,
    scan,
    startWith,
    switchMap,
    take,
    takeUntil,
    tap,
    timer,
} from 'rxjs';

import { DeviceCopyGate } from '../../../core/auth/device-copy-gate';
import { SignOutChecks } from '../../../core/auth/sign-out-checks';
import { ANNOTATIONS_CONFIG, AnnotationsConfig } from '../../../core/config/annotations-config.token';
import { HISTORY_CONFIG, HistoryConfig } from '../../../core/config/history-config.token';
import { SYNC_CONFIG, SyncConfig } from '../../../core/config/sync-config.token';
import { toAppError } from '../../../core/error/app-error';
import { NETWORK_ONLINE } from '../../../core/lifecycle/online.token';
import { PAGE_RETURN } from '../../../core/lifecycle/page-return.token';
import { PAGE_VISIBLE } from '../../../core/lifecycle/page-visible.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';
import { LazyDialog } from '../../../shared';
import { accountActions, selectSession, Session } from '../../account';
import { annotationsActions } from '../../annotations';
import { historyActions } from '../../search';
import { confirmOtherAccount, confirmSignOut } from '../components/sync-dialogs';
import { applyRemote } from '../data/apply-remote';
import { backoff, SyncAttempts } from '../data/backoff';
import { combine, combinedMadeAt, CombineLimits, CombineResult } from '../data/combine';
import { FinishedCombine, ShownCopy, SyncDeviceCopy } from '../data/device-copy';
import { diffSnapshots } from '../data/diff';
import { nextBatch, outboxCount, pendingItemKeys, refusedEntries, toOutboxEntries } from '../data/outbox';
import { ChangeIds, SyncClock } from '../data/sync-clock';
import { isRetryable, toSyncFailure } from '../data/sync-errors';
import { SyncLeader } from '../data/sync-leader';
import { SYNC_NOTICES } from '../data/sync-messages';
import { SyncStorage } from '../data/sync-storage';
import { SyncApi } from '../data/sync.api';
import {
    CombineSummary,
    DeviceCopyRemovalReason,
    OutboxEntry,
    StagedCombine,
    SyncError,
    SyncMeta,
    SyncNotice,
    SyncPhase,
    TrackedCause,
    TrackedSnapshot,
} from '../data/sync.models';
import { ChangeResult, MAX_ANNOTATED_IMAGES, SyncRecord } from '../data/sync.schemas';

import { SyncNotices } from './sync-notices';
import { syncActions } from './sync.actions';
import { syncFeature, SyncState } from './sync.reducer';
import {
    selectCanSync,
    selectInboxView,
    selectOnline,
    selectOwner,
    selectShownCopy,
    selectSignedInAccountId,
    selectSignOutView,
    selectSyncState,
    selectTrackedSnapshot,
    selectTracking,
} from './sync.selectors';

/** Other tabs answer or queue changes in bursts (a push acknowledges up to 100): they are counted once. */
export const OTHER_TABS_SETTLE_MS = 100;

const CHANGE: TrackedCause = { kind: 'change' };
const UNTRACKED: TrackedCause = { kind: 'untracked' };
const HISTORY_CLEARED: TrackedCause = { kind: 'history-cleared' };

/** What came from the account or another tab is never sent back (FR-008, plan «Tracking»). */
const UNTRACKED_TYPES: ReadonlySet<string> = new Set([
    historyActions.hydrated.type,
    historyActions.remoteApplied.type,
    historyActions.remoteHeld.type,
    annotationsActions.hydrated.type,
    annotationsActions.remoteApplied.type,
    annotationsActions.remoteHeld.type,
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
 * PWA FR-019 (QA 2026-12-06 BUG 6): nor while the browser says it is offline
 * — the request could only fail (through the worker, as a `504`), and the
 * state would turn from "waiting — offline" to a failure; the connection's
 * return sends what waits (FR-015).
 */
function whenLeading<T>(store: Store, leader: SyncLeader): OperatorFunction<T, T> {
    return source =>
        source.pipe(
            concatLatestFrom(() => [store.select(selectCanSync), store.select(selectOnline)]),
            filter(([, canSync, isOnline]) => canSync && isOnline),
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
    if (!isRetryable(mapped)) return { error: mapped, retryAt: null };
    // FR-016; a rate limit's `Retry-After` is a floor on the wait (security review of the API half, 2026-12-04).
    const waitMs = Math.max(backoff(attempts.next(), config), (appError.retryAfterSeconds ?? 0) * 1000);
    const retryAt = Date.now() + waitMs;
    return { error: mapped, retryAt };
}

const isOnline = (action: ReturnType<typeof syncActions.connectivityChanged>): boolean => action.online;

const STORAGE_FULL: SyncError = { kind: 'failed', reason: 'storage-full' };

/** A combine left device polygons out because the account uses their ids on other images: said, never silent. */
function logCollisions(result: CombineResult, logger: AppLogger): void {
    if (result.collidingPolygonIds.length === 0) return;
    logger.warn('Polygons whose id the account uses on another image were left out of the combine', {
        polygons: result.collidingPolygonIds.length,
    });
}
const UNAVAILABLE: SyncError = { kind: 'failed', reason: 'unavailable' };

/** A push the account refused as invalid (`validation.failed`, `sync.polygon-image-changed`, FR-026). */
const UNPROCESSABLE = 422;

/** The source features' limits a combine keeps (FR-006), from their config tokens. */
function limitsOf(historyConfig: HistoryConfig, annotationsConfig: AnnotationsConfig): CombineLimits {
    return {
        maxPhrases: historyConfig.maxEntries,
        maxPolygonsPerImage: annotationsConfig.maxPolygonsPerImage,
    };
}

/** The actions that make a written-out combine the stores' and sync's (FR-005, FR-007). */
function combineDone(done: FinishedCombine, staged: StagedCombine): Action[] {
    return [
        historyActions.hydrated({ entries: done.phrases }),
        annotationsActions.hydrated(done.annotations),
        syncActions.combineFinished({
            summary: staged.summary,
            owner: staged.accountId,
            cursor: staged.cursor,
            outbox: done.outbox,
        }),
        ...refused(done.isStored),
    ];
}

/** FR-020: a write the browser refused is said, after the action that set the state it belongs to. */
function refused(isStored: boolean): Action[] {
    return isStored ? [] : [syncActions.storageRefused()];
}

/**
 * FR-015, FR-005: the stored meta and outbox are read once, when sync starts
 * — and a combine a reload interrupted is written out again from its staged
 * copy: the copy is repeated, never the summing. Deferred, so storage is
 * read on subscription.
 */
const start = createEffect(
    (
        storage: SyncStorage = inject(SyncStorage),
        copy: SyncDeviceCopy = inject(SyncDeviceCopy),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
    ) => {
        return defer(() => {
            const meta = storage.loadMeta();
            if (meta?.phase === 'combining' && meta.staged) {
                const staged = meta.staged;
                const done = copy.finishCombine(staged);
                return from([
                    syncActions.started({ meta: done.meta, outbox: done.outbox }),
                    ...combineDone(done, staged),
                ]);
            }
            // FR-017: a hide a reload interrupted is finished; with no account's copy shown there is
            // nothing to wait for, and the device shows what it holds at once.
            copy.finishHide();
            if ((meta?.owner ?? null) === null) gate.release();
            const outbox = outboxCount(storage.loadOutbox(), meta?.owner ?? meta?.hidden?.owner ?? null);
            return of(syncActions.started({ meta, outbox }));
        });
    },
    { functional: true },
);

/**
 * FR-001, FR-008, FR-013 (plan «Tracking»): every action is compared with
 * the stores before it — references only — and what the user changed is
 * queued for the owner, each change under a key of its own (FR-015). Without
 * an owner, or while the copy is not shown (FR-017: the gate is shut),
 * nothing is recorded; what came from the account or another tab only moves
 * the baseline.
 */
const track = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        storage: SyncStorage = inject(SyncStorage),
        clock: SyncClock = inject(SyncClock),
        ids: ChangeIds = inject(ChangeIds),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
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
                    // FR-017: a copy not shown yet (the session unknown, or the copy hidden) is nobody's to change.
                    if (before === null || before === snapshot || owner === null || !gate.isOpen) return EMPTY;
                    const changes = diffSnapshots(before, snapshot, causeOf(action));
                    if (changes.length === 0) return EMPTY;
                    const madeAt = clock.now();
                    const entries = toOutboxEntries(changes, {
                        accountId: owner,
                        baseCursor: cursor,
                        nextId: () => ids.next(),
                        madeAt: () => madeAt,
                    });
                    const isStored = entries.map(entry => storage.putEntry(entry)).every(Boolean);
                    return from([
                        syncActions.changesQueued({ outbox: outboxCount(storage.loadOutbox(), owner) }),
                        ...refused(isStored),
                    ]);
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
 * Changes the account refuses as invalid (422) leave the outbox with a
 * notice and the rest goes on (FR-015, changed 2026-12-05).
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
                                const { hasProgressed, isStored } = settle(batch, result.results, storage);
                                if (!hasProgressed) {
                                    // FR-016: an answer about none of the changes sent is a failure, tried again later.
                                    logger.warn('Sync push was answered without any of its changes', {
                                        sent: batch.length,
                                        answered: result.results.length,
                                    });
                                    const retryAt = Date.now() + backoff(attempts.next(), config);
                                    return of(syncActions.pushFailed({ error: UNAVAILABLE, retryAt }));
                                }
                                attempts.succeeded();
                                const outbox = outboxCount(storage.loadOutbox(), owner);
                                const succeeded = syncActions.pushSucceeded({
                                    results: result.results,
                                    trimmed: result.trimmed,
                                    quota: result.quota,
                                    at: Date.now(),
                                    outbox,
                                });
                                const more = nextBatch(storage.loadOutbox(), owner, config.pushBatchSize).batch;
                                const next = more.length > 0 ? pushRest(owner) : of(syncActions.pullRequested());
                                return concat(from([succeeded, ...refused(isStored)]), next);
                            }),
                            catchError((error: unknown) => {
                                const appError = toAppError(error);
                                const fields = (appError.fieldIssues ?? []).map(issue => issue.field);
                                // FR-015 (changed 2026-12-05, QA re-test 2 BUG 2): sending a refused change again
                                // is refused again and blocks every change after it — it leaves the queue, said once;
                                // the device copy keeps its data. The rest of the batch goes on. A refusal that names
                                // no change drops nothing and stops sync: reload (owner 2026-12-05).
                                const refusedChanges =
                                    appError.status === UNPROCESSABLE ? refusedEntries(batch, fields) : [];
                                if (refusedChanges.length === 0) {
                                    return of(syncActions.pushFailed(failure(error, attempts, config, logger, 'push')));
                                }
                                storage.removeEntries(refusedChanges.map(entry => entry.change.id));
                                logger.warn('Sync push: the account refused changes; they left the queue', {
                                    refused: refusedChanges.length,
                                    fields,
                                });
                                // ADR-0009: as before every batch, older changes of an item a newer one replaces go unsent.
                                const { batch: more, stale: replaced } = nextBatch(
                                    storage.loadOutbox(),
                                    owner,
                                    config.pushBatchSize,
                                );
                                storage.removeEntries(replaced.map(entry => entry.change.id));
                                const outbox = outboxCount(storage.loadOutbox(), owner);
                                return concat(
                                    of(syncActions.changesRefused({ count: refusedChanges.length, outbox })),
                                    more.length > 0 ? pushRest(owner) : of(syncActions.pullRequested()),
                                );
                            }),
                        ),
                );
            });

        const soon$ = actions$.pipe(
            ofType(syncActions.changesQueued, syncActions.outboxChanged),
            debounceTime(config.pushDelayMs),
        );
        const now$ = merge(
            actions$.pipe(ofType(syncActions.syncRequested)),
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
 * ones wait for the quota (FR-027). `hasProgressed` is `false` when nothing
 * of the batch was answered — a failure, never a reason to send it again at
 * once; `isStored` is `false` when the browser refused to mark one held.
 */
function settle(
    batch: readonly OutboxEntry[],
    results: readonly ChangeResult[],
    storage: SyncStorage,
): { hasProgressed: boolean; isStored: boolean } {
    const byId = new Map(batch.map(entry => [entry.change.id, entry]));
    const answered: string[] = [];
    let hasProgressed = false;
    let isStored = true;
    for (const result of results) {
        const entry = byId.get(result.id);
        if (!entry) continue;
        hasProgressed = true;
        if (result.outcome === 'over-quota') isStored = storage.putEntry({ ...entry, held: true }) && isStored;
        else answered.push(result.id);
    }
    storage.removeEntries(answered);
    return { hasProgressed, isStored };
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
            actions$.pipe(ofType(syncActions.syncRequested, syncActions.pullRequested)),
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
 * FR-009, FR-010, FR-011, FR-019 (plan «Effects» applyInbox): records in the
 * inbox reach the stores — the newest version of each item, except items
 * with a change of this device still waiting (the push decides those). While
 * the user is in the middle of something here they are stored at once, and
 * the cursor moves past them, so the other tabs show them (FR-010, changed
 * 2026-12-04); this tab shows them when the action ends. A gesture's end is
 * dispatched before its fact, so they land first and the user's action stays
 * the newer. A change made meanwhile takes its item out of what is stored.
 */
const applyInbox = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        storage: SyncStorage = inject(SyncStorage),
    ) => {
        // Which store holds records back from its display: it is told again when they change or are shown.
        let isHistoryHeld = false;
        let isAnnotationsHeld = false;
        return actions$.pipe(
            ofType(
                syncActions.pageReceived,
                syncActions.pushSucceeded,
                syncActions.changesQueued,
                syncActions.outboxChanged,
                annotationsActions.gestureChanged,
                historyActions.suggestionsToggled,
            ),
            concatLatestFrom(() => store.select(selectInboxView)),
            filter(([, view]) => view.inbox.length > 0 && view.owner !== null),
            mergeMap(([, view]) => {
                const { history, annotations } = applyRemote(
                    view.inbox,
                    pendingItemKeys(storage.loadOutbox(), view.owner),
                );
                const hasHistory = history.upserts.length > 0 || history.removals.length > 0;
                const hasAnnotations =
                    annotations.images.length + annotations.polygons.length + annotations.removedPolygonIds.length > 0;
                const actions: Action[] = [];
                if (view.isBusy) {
                    if (hasHistory || isHistoryHeld) actions.push(historyActions.remoteHeld(history));
                    if (hasAnnotations || isAnnotationsHeld) actions.push(annotationsActions.remoteHeld(annotations));
                    isHistoryHeld = hasHistory;
                    isAnnotationsHeld = hasAnnotations;
                    actions.push(syncActions.inboxStored({ cursor: view.cursor }));
                    return from(actions);
                }
                if (hasHistory || isHistoryHeld) actions.push(historyActions.remoteApplied(history));
                if (hasAnnotations || isAnnotationsHeld) actions.push(annotationsActions.remoteApplied(annotations));
                isHistoryHeld = false;
                isAnnotationsHeld = false;
                actions.push(syncActions.inboxApplied({ cursor: view.cursor }));
                return from(actions);
            }),
        );
    },
    { functional: true },
);

/**
 * FR-009, FR-019 (QA 2026-12-04): a tab that does not lead never talks to the
 * account, so when it opens with the owner signed in, or comes back to the
 * foreground, it asks the leader to sync; what the leader pulls reaches it
 * through the shared storage. The leader handles those moments itself.
 */
const askLeader = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        leader: SyncLeader = inject(SyncLeader),
        pageReturn$: Observable<void> = inject(PAGE_RETURN),
    ) => {
        // As `becameReady`, for a tab that does not lead: opened with the owner signed in, or back in front.
        // The session is read once sync has started, as `reconcile` does.
        return actions$.pipe(
            ofType(syncActions.started),
            take(1),
            switchMap(() => store.select(selectCanSync)),
            distinctUntilChanged(),
            switchMap(canSync =>
                canSync ? merge(of(undefined), pageReturn$).pipe(concatLatestFrom(() => leader.isLeader$)) : EMPTY,
            ),
            filter(([, isLeader]) => !isLeader),
            tap(() => leader.askToSync()),
        );
    },
    { functional: true, dispatch: false },
);

/** FR-009, FR-019: another tab opened or came back — the leader pushes what waits and pulls, now. */
const answerOtherTabs = createEffect(
    (store: Store = inject<Store>(Store), leader: SyncLeader = inject(SyncLeader)) => {
        return leader.asked$.pipe(
            whenLeading(store, leader),
            map(() => syncActions.syncRequested()),
        );
    },
    { functional: true },
);

/**
 * FR-016: a failed push or pull that may succeed later is tried again when
 * its back-off is over; a success, a reconnection (which tries at once) or
 * the copy leaving the device cancels the wait. A pull that succeeds is no
 * success of a push still waiting for its retry (a throttle's `Retry-After`,
 * QA 2026-12-05 BUG 3): that wait stands until the push starts again.
 */
const retry = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        now: () => number = Date.now,
        attempts: SyncAttempts = inject(SyncAttempts),
    ) => {
        let isPushWaiting = false;
        const pushes$ = actions$.pipe(
            ofType(syncActions.pushFailed, syncActions.pushStarted),
            tap(action => {
                isPushWaiting = action.type === syncActions.pushFailed.type && action.retryAt !== null;
            }),
            ignoreElements(),
        );
        const waits$ = actions$.pipe(
            ofType(syncActions.pushFailed, syncActions.pullFailed),
            map(({ retryAt }) => retryAt),
        );
        const cancels$ = merge(
            actions$.pipe(
                ofType(
                    syncActions.pushSucceeded,
                    syncActions.connectivityChanged,
                    syncActions.deviceCopyRemoved,
                    syncActions.ownerReleased,
                ),
                tap(() => (isPushWaiting = false)),
            ),
            actions$.pipe(
                ofType(syncActions.pageReceived),
                filter(() => !isPushWaiting),
            ),
        ).pipe(map(() => null));
        const retries$ = merge(waits$, cancels$).pipe(
            switchMap(retryAt =>
                retryAt === null
                    ? EMPTY
                    : timer(Math.max(0, retryAt - now())).pipe(
                          map(() => {
                              // FR-016: the next failure waits twice as long — one step per retry made.
                              attempts.retried();
                              return syncActions.syncRequested();
                          }),
                      ),
            ),
        );
        return merge(pushes$, retries$);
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
            mergeMap(owner => {
                const released = storage
                    .loadOutbox()
                    .filter(entry => entry.accountId === owner && entry.held)
                    .map(entry => storage.putEntry({ ...entry, held: false }));
                return from([
                    syncActions.outboxChanged({ outbox: outboxCount(storage.loadOutbox(), owner) }),
                    ...refused(released.every(Boolean)),
                ]);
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

/** Two states of sync shown alike: the same status, and the same reason and retry time where it has them. */
function isSamePhase(a: SyncPhase, b: SyncPhase): boolean {
    if (a.status === 'waiting' && b.status === 'waiting') return a.reason === b.reason;
    if (a.status === 'failed' && b.status === 'failed') return a.reason === b.reason && a.retryAt === b.retryAt;
    return a.status === b.status;
}

/** What of the state the meta carries is unchanged: the leader has nothing new to write (re-review 2026-12-05). */
function isSameMeta(a: SyncState, b: SyncState): boolean {
    return (
        a.owner === b.owner &&
        a.cursor === b.cursor &&
        a.lastSuccessAt === b.lastSuccessAt &&
        isSamePhase(a.phase, b.phase)
    );
}

function isStorageFull(phase: SyncPhase): boolean {
    return phase.status === 'failed' && phase.reason === 'storage-full';
}

/** Actions the leader does not write the meta after: another tab's write, and a refused write itself. */
const NOT_WRITTEN_AFTER: ReadonlySet<string> = new Set([
    syncActions.metaChangedElsewhere.type,
    syncActions.storageRefused.type,
]);

/**
 * FR-018, FR-019, FR-020: the leader writes the owner, the cursor and the
 * state into the meta after a sync action that changed them, so a reload resumes from it
 * and every tab shows the same state. Not while combining (the meta holds
 * the staged copy then) and not without an owner (nothing to resume). A
 * write the browser refuses is said once (FR-020).
 */
const status = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        storage: SyncStorage = inject(SyncStorage),
        leader: SyncLeader = inject(SyncLeader),
    ) => {
        return actions$.pipe(
            filter(action => action.type.startsWith('[Sync]') && !NOT_WRITTEN_AFTER.has(action.type)),
            concatLatestFrom(() => store.select(selectSyncState)),
            filter(([, state]) => state.owner !== null && state.phase.status !== 'combining'),
            concatLatestFrom(() => leader.isLeader$),
            filter(([, isLeader]) => isLeader),
            // A few fields compared, and storage read only for a meta that changed (re-review 2026-12-05).
            distinctUntilChanged(([[, a]], [[, b]]) => isSameMeta(a, b)),
            map(([[, state]]) => metaOf(state, storage.loadMeta())),
            // Refused once is said once: the state then says storage-full until the page closes.
            filter(meta => !storage.saveMeta(meta) && !isStorageFull(meta.status)),
            map(() => syncActions.storageRefused()),
        );
    },
    { functional: true },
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

/** A session as reconcile tells sessions apart: a re-check of the same account is no news. */
function sessionKey(session: Session): string {
    switch (session.status) {
        case 'signed-in':
            return `signed-in:${session.account.id}`;
        case 'signed-out':
            return `signed-out:${session.reason}`;
        default:
            return session.status;
    }
}

interface SessionChange {
    readonly session: Session;
    /** The account signed in just before — whose copy a sign-out removes (plan «Session reconcile»). */
    readonly previous: string | null;
}

/** FR-018, FR-021, FR-024, SC-010: the copy leaves the device; the stores show a device never used. */
function removedCopy(copy: SyncDeviceCopy, gate: DeviceCopyGate, reason: DeviceCopyRemovalReason): Observable<Action> {
    return defer(() => {
        copy.remove();
        gate.release();
        return from([
            historyActions.hydrated({ entries: [] }),
            annotationsActions.hydrated({ images: [], polygons: [] }),
            syncActions.deviceCopyRemoved({ reason }),
        ]);
    });
}

function isEmptyCopy(snapshot: TrackedSnapshot): boolean {
    return snapshot.phrases.length === 0 && snapshot.polygons.length === 0;
}

/**
 * FR-017 (changed 2026-12-04): the owner's session ended — its copy is set
 * aside, the stores show a device without an account, and nothing is queued
 * for the owner until it is back. The stores' copy is written first when the
 * page shows it; before that (a cold start) storage holds the whole copy. A
 * browser that cannot hold the copy twice while it moves leaves it in place,
 * still not shown, and the gate stays shut — nothing made meanwhile is
 * written over it — and the indicator says storage is full (FR-020). The
 * owner signing in again shows the copy in place, with nothing to write;
 * a reload tries the hide again (re-review 2026-12-05).
 */
function hiddenCopy(
    copy: SyncDeviceCopy,
    gate: DeviceCopyGate,
    storage: SyncStorage,
    logger: AppLogger,
    shown: ShownCopy,
    owner: string,
): Observable<Action> {
    return defer(() => {
        const isHidden = copy.hide(gate.isOpen ? shown : null);
        if (isHidden) {
            gate.release();
        } else {
            logger.warn('The account copy could not be set aside; it stays in place and is not shown');
            gate.hold();
        }
        return from([
            historyActions.hydrated({ entries: [] }),
            annotationsActions.hydrated({ images: [], polygons: [] }),
            syncActions.copyHidden({ outbox: outboxCount(storage.loadOutbox(), owner) }),
            ...refused(isHidden),
        ]);
    });
}

/** What restoring a hidden copy needs besides the copy itself. */
interface RestoreTools {
    readonly copy: SyncDeviceCopy;
    readonly storage: SyncStorage;
    readonly gate: DeviceCopyGate;
    readonly limits: CombineLimits;
    readonly clock: SyncClock;
    readonly ids: ChangeIds;
    readonly logger: AppLogger;
}

/**
 * FR-017 (changed 2026-12-04): the owner signed in again — its copy is shown
 * again and its waiting changes are sent (`becameReady`). What the device
 * made meanwhile, without an account, joins it as device data on sign-in
 * (FR-005): combined with the hidden copy by the source features' rules,
 * staged in one write, its changes queued at the hidden copy's cursor, and
 * told in one message (FR-007). A copy already the owner's in storage —
 * another tab restored it, or it could not be set aside — is followed.
 */
function restoredCopy(tools: RestoreTools, accountId: string, meanwhile: TrackedSnapshot): Observable<Action> {
    const { copy, storage, gate } = tools;
    return defer((): Observable<Action> => {
        const hidden = copy.hiddenCopy();
        gate.release();
        if (hidden === null) {
            const meta = storage.loadMeta();
            if (meta?.owner !== accountId) return EMPTY;
            const stored = copy.read();
            return from([
                historyActions.hydrated({ entries: stored.phrases }),
                annotationsActions.hydrated(stored.annotations),
                syncActions.copyRestored({ meta, outbox: outboxCount(storage.loadOutbox(), accountId) }),
            ]);
        }
        if (isEmptyCopy(meanwhile)) {
            const done = copy.unhide();
            if (done === null) return EMPTY;
            return from([
                historyActions.hydrated({ entries: done.phrases }),
                annotationsActions.hydrated(done.annotations),
                syncActions.copyRestored({ meta: done.meta, outbox: done.outbox }),
                ...refused(done.isStored),
            ]);
        }
        const own: TrackedSnapshot = {
            phrases: hidden.phrases,
            images: hidden.annotations.images,
            polygons: hidden.annotations.polygons,
        };
        // Both copies are this device's, on its own clock: no offset to rebase by (ADR-0009).
        const result = combine(meanwhile, own, 0, tools.limits);
        logCollisions(result, tools.logger);
        const now = tools.clock.now();
        const staged: StagedCombine = {
            accountId,
            cursor: hidden.cursor,
            phrases: result.snapshot.phrases,
            images: result.snapshot.images,
            polygons: result.snapshot.polygons,
            entries: toOutboxEntries(result.changes, {
                accountId,
                baseCursor: hidden.cursor,
                nextId: () => tools.ids.next(),
                madeAt: change => combinedMadeAt(change, own, 0, now),
            }),
            summary: result.summary,
        };
        if (!storage.stage(staged)) {
            tools.logger.warn('The returning copy and what was made meanwhile do not fit in browser storage', {
                entries: staged.entries.length,
            });
            return of(syncActions.combineFailed({ error: STORAGE_FULL }));
        }
        return from(combineDone(copy.finishCombine(staged), staged));
    });
}

/**
 * FR-018 (QA 2026-12-05 BUG 1): the stored meta no longer names `other` — the
 * page that asked about its copy has had its answer, and acted on it.
 */
function otherAccountLetGo(storage: SyncStorage, other: string): Observable<void> {
    return storage.metaChanges().pipe(
        filter(() => {
            const meta = storage.loadMeta();
            return meta?.owner !== other && meta?.hidden?.owner !== other;
        }),
        take(1),
        map((): void => undefined),
    );
}

/**
 * FR-005, FR-018, FR-019 (QA 2026-12-05 BUG 1): another page of the profile
 * asked about the other account's copy and the user continued there. This
 * page touches nothing in storage: it shows what the device holds now, and
 * joins it to the signed-in account as that page did — the leading page
 * combines it (FR-019), every other page follows its meta. A copy another
 * page has already taken for the account is only followed.
 */
function continuedElsewhere(
    copy: SyncDeviceCopy,
    gate: DeviceCopyGate,
    storage: SyncStorage,
    accountId: string,
): Observable<Action> {
    return defer(() => {
        gate.release();
        const meta = storage.loadMeta();
        const stored = copy.read();
        const shown: Action[] = [
            historyActions.hydrated({ entries: stored.phrases }),
            annotationsActions.hydrated(stored.annotations),
        ];
        if (meta !== null && (meta.owner === accountId || meta.staged?.accountId === accountId)) return from(shown);
        const snapshot: TrackedSnapshot = {
            phrases: stored.phrases,
            images: stored.annotations.images,
            polygons: stored.annotations.polygons,
        };
        return from([
            ...shown,
            isEmptyCopy(snapshot) ? syncActions.ownerAdopted({ accountId }) : syncActions.combineStarted(),
        ]);
    });
}

/** Account actions that say where this page's next session comes from: another page, or this one. */
const SESSION_ORIGINS = [
    accountActions.sessionChangedElsewhere,
    accountActions.signInSucceeded,
    accountActions.signUpSucceeded,
    accountActions.sessionCheckRequested,
] as const;

/**
 * FR-005, FR-017, FR-018, FR-021, FR-024 (plan «Session reconcile»): what
 * the session means for the device copy, once sync has read its meta — and
 * so when the history and polygons may be shown (the gate, FR-017). The
 * owner signed in on a page that shows its copy needs nothing here: sync
 * resumes by itself (`becameReady`). While the account service cannot be
 * reached the copy is shown: the session has not been found ended, and the
 * device works on its copy offline (FR-015). Another account's copy is asked
 * about once, on the page where that account signed in or the app opened;
 * a page that heard of the sign-in from another page waits for the answer
 * given there (QA 2026-12-05 BUG 1).
 */
const reconcile = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        copy: SyncDeviceCopy = inject(SyncDeviceCopy),
        dialog: Pick<LazyDialog, 'confirm'> = inject(LazyDialog),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
        storage: SyncStorage = inject(SyncStorage),
        historyConfig: HistoryConfig = inject(HISTORY_CONFIG),
        annotationsConfig: AnnotationsConfig = inject(ANNOTATIONS_CONFIG),
        clock: SyncClock = inject(SyncClock),
        ids: ChangeIds = inject(ChangeIds),
        logger: AppLogger = inject(AppLogger),
    ) => {
        const tools: RestoreTools = {
            copy,
            storage,
            gate,
            limits: limitsOf(historyConfig, annotationsConfig),
            clock,
            ids,
            logger,
        };
        // The session is read after each action, not as the store changes: the store changes before the
        // action reaches the effects, so a sign-in on this page would be judged by the origin of the
        // session before it — "another page" once this page had heard of the last session from one, and
        // then no page asked (QA 2026-12-05 re-test 2 BUG 1). `origins$` hears each action first.
        const sessions$ = actions$.pipe(
            startWith(null),
            concatLatestFrom(() => store.select(selectSession)),
            map(([, session]) => session),
            distinctUntilChanged((a, b) => sessionKey(a) === sessionKey(b)),
            scan(
                (last: SessionChange | null, session): SessionChange => ({
                    session,
                    previous: last?.session.status === 'signed-in' ? last.session.account.id : (last?.previous ?? null),
                }),
                null,
            ),
            filter((change): change is SessionChange => change !== null),
        );
        let isFromOtherPage = false;
        const origins$ = actions$.pipe(
            ofType(...SESSION_ORIGINS),
            tap(action => (isFromOtherPage = action.type === accountActions.sessionChangedElsewhere.type)),
            ignoreElements(),
        );
        const reconciled$ = actions$.pipe(
            ofType(syncActions.started),
            take(1),
            switchMap(() => sessions$),
            concatLatestFrom(() => [
                store.select(selectSyncState),
                store.select(selectTrackedSnapshot),
                store.select(selectShownCopy),
            ]),
            mergeMap(([{ session, previous }, state, snapshot, shown]): Observable<Action> => {
                const owner = state.owner;
                if (session.status === 'checking') return EMPTY;
                if (session.status === 'unavailable') {
                    gate.release();
                    return EMPTY;
                }
                if (session.status === 'signed-in') {
                    const id = session.account.id;
                    if (state.phase.status === 'combining') return EMPTY;
                    if (owner === id) {
                        gate.release();
                        return EMPTY;
                    }
                    // The persisted word: whose copy is hidden, or stored (FR-017).
                    const meta = storage.loadMeta();
                    const hiddenOwner = meta?.hidden?.owner ?? null;
                    if (owner === null && (hiddenOwner === id || meta?.owner === id)) {
                        return restoredCopy(tools, id, snapshot);
                    }
                    if (owner === null && hiddenOwner === null) {
                        gate.release();
                        return of(
                            isEmptyCopy(snapshot)
                                ? syncActions.ownerAdopted({ accountId: id })
                                : syncActions.combineStarted(),
                        );
                    }
                    // FR-018: another account's copy, shown or hidden — the dialog first; nothing shown meanwhile.
                    const other = owner ?? hiddenOwner;
                    if (other === null) return EMPTY;
                    const asked$ = isFromOtherPage
                        ? NEVER
                        : confirmOtherAccount(dialog, state.pending).pipe(
                              map(isConfirmed =>
                                  isConfirmed
                                      ? syncActions.otherAccountConfirmed()
                                      : syncActions.otherAccountCancelled(),
                              ),
                          );
                    // Answered on another page: this page follows; a session that changes meanwhile ends the wait.
                    const answered$ = otherAccountLetGo(storage, other).pipe(
                        mergeMap(() => continuedElsewhere(copy, gate, storage, id)),
                    );
                    const sessionEnds$ = store
                        .select(selectSession)
                        .pipe(filter(next => sessionKey(next) !== sessionKey(session)));
                    return race(asked$, answered$).pipe(takeUntil(sessionEnds$));
                }
                if (owner === null) {
                    gate.release();
                    return EMPTY;
                }
                // PWA FR-024 (changed 2026-12-06): a sign-out after a start that never reached the account (offline)
                // is the owner's own — the device holds no other account's copy to protect.
                const isOwnersSession = previous === owner || (previous === null && session.reason === 'signed-out');
                const hide = (): Observable<Action> => hiddenCopy(copy, gate, storage, logger, shown, owner);
                switch (session.reason) {
                    case 'account-deleted':
                        return removedCopy(copy, gate, 'account-deleted');
                    // Accounts FR-016 (owner 2026-12-05: "Text about the deletion, data as is"): a deletion in another
                    // tab is a sign-out elsewhere here, as it always was — the deleting tab alone decides about the copy.
                    case 'signed-out':
                    case 'signed-out-elsewhere':
                    case 'deleted-elsewhere':
                        return isOwnersSession ? removedCopy(copy, gate, 'signed-out') : hide();
                    case 'deleted-here':
                        if (!isOwnersSession) return hide();
                        if (session.way === 'password') return removedCopy(copy, gate, 'signed-out');
                        copy.release();
                        gate.release();
                        return of(syncActions.ownerReleased());
                    case 'session-expired':
                    case 'none':
                        return hide();
                }
            }),
        );
        return merge(origins$, reconciled$);
    },
    { functional: true },
);

/**
 * FR-018 (plan «Effects» otherAccount): the user chose — drop the other
 * account's copy and take the signed-in account's, or keep it and sign the
 * new session out. A hidden copy (FR-017) leaves with its waiting changes;
 * what the device shows was made without an account, so it joins the
 * signed-in account as device data (FR-005). What is gone already — another
 * page answered first — is not removed again: the device's data then joins
 * the account (QA 2026-12-05 BUG 1).
 */
const otherAccount = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        copy: SyncDeviceCopy = inject(SyncDeviceCopy),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
        storage: SyncStorage = inject(SyncStorage),
    ) => {
        return actions$.pipe(
            ofType(syncActions.otherAccountConfirmed, syncActions.otherAccountCancelled),
            concatLatestFrom(() => [
                store.select(selectSignedInAccountId),
                store.select(selectTrackedSnapshot),
                store.select(selectOwner),
            ]),
            mergeMap(([action, accountId, snapshot, owner]) => {
                if (action.type === syncActions.otherAccountCancelled.type)
                    return of(accountActions.signOutRequested());
                const join =
                    accountId === null
                        ? EMPTY
                        : of(
                              isEmptyCopy(snapshot)
                                  ? syncActions.ownerAdopted({ accountId })
                                  : syncActions.combineStarted(),
                          );
                const meta = storage.loadMeta();
                if (meta?.hidden) {
                    copy.release();
                    return concat(of(syncActions.deviceCopyRemoved({ reason: 'other-account' })), join);
                }
                const shownOwner = owner ?? meta?.owner ?? null;
                if (shownOwner !== null && shownOwner !== accountId) {
                    const adopt = accountId === null ? EMPTY : of(syncActions.ownerAdopted({ accountId }));
                    return concat(removedCopy(copy, gate, 'other-account'), adopt);
                }
                // Nothing of the other account is left on the device: another page answered first.
                gate.release();
                const isTaken = meta !== null && (meta.owner === accountId || meta.staged?.accountId === accountId);
                return isTaken ? EMPTY : join;
            }),
        );
    },
    { functional: true },
);

/** The whole account, every page from 0, in memory (FR-005: combining needs the account's copy at once). */
interface FullPull {
    readonly records: readonly SyncRecord[];
    readonly cursor: number;
    /** `serverTime − device time` when the last page arrived (ADR-0009: the combine rebases by it). */
    readonly offsetMs: number;
}

function fullPull(
    api: SyncApi,
    pageSize: number,
    since = 0,
    records: readonly SyncRecord[] = [],
): Observable<FullPull> {
    return api.pull(since, pageSize).pipe(
        mergeMap(page => {
            const all = [...records, ...page.records];
            if (page.hasMore) return fullPull(api, pageSize, page.cursor, all);
            return of({ records: all, cursor: page.cursor, offsetMs: page.serverTime - Date.now() });
        }),
    );
}

/**
 * FR-005, FR-006, FR-007 (plan «Effects» combine): a device with data made
 * without an account signs in — the whole account is pulled, combined with
 * the device's copy by the source features' rules, and staged in one write
 * before anything else is touched; then the copy and its changes are
 * written out and pushed. Only the leading tab combines (FR-019: the others
 * follow its meta); a session that changes meanwhile stops it.
 */
const combineCopies = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        store: Store = inject<Store>(Store),
        api: SyncApi = inject(SyncApi),
        storage: SyncStorage = inject(SyncStorage),
        copy: SyncDeviceCopy = inject(SyncDeviceCopy),
        leader: SyncLeader = inject(SyncLeader),
        config: SyncConfig = inject(SYNC_CONFIG),
        historyConfig: HistoryConfig = inject(HISTORY_CONFIG),
        annotationsConfig: AnnotationsConfig = inject(ANNOTATIONS_CONFIG),
        clock: SyncClock = inject(SyncClock),
        ids: ChangeIds = inject(ChangeIds),
        attempts: SyncAttempts = inject(SyncAttempts),
        logger: AppLogger = inject(AppLogger),
    ) => {
        const limits = limitsOf(historyConfig, annotationsConfig);
        const run = (accountId: string): Observable<Action> =>
            fullPull(api, config.pullPageSize).pipe(
                concatLatestFrom(() => store.select(selectTrackedSnapshot)),
                mergeMap(([pulled, local]): Observable<Action> => {
                    const remote = applyRemote(pulled.records, new Set());
                    const account: TrackedSnapshot = {
                        phrases: remote.history.upserts,
                        images: remote.annotations.images,
                        polygons: remote.annotations.polygons,
                    };
                    const result = combine(local, account, pulled.offsetMs, limits);
                    logCollisions(result, logger);
                    const now = clock.now();
                    const entries = toOutboxEntries(result.changes, {
                        accountId,
                        baseCursor: pulled.cursor,
                        nextId: () => ids.next(),
                        madeAt: change => combinedMadeAt(change, account, pulled.offsetMs, now),
                    });
                    const staged: StagedCombine = {
                        accountId,
                        cursor: pulled.cursor,
                        phrases: result.snapshot.phrases,
                        images: result.snapshot.images,
                        polygons: result.snapshot.polygons,
                        entries,
                        summary: result.summary,
                    };
                    if (!storage.stage(staged)) {
                        logger.warn('The combined copy does not fit in browser storage', { entries: entries.length });
                        return of(syncActions.combineFailed({ error: STORAGE_FULL }));
                    }
                    attempts.succeeded();
                    return from(combineDone(copy.finishCombine(staged), staged));
                }),
                catchError((error: unknown) => {
                    const appError = toAppError(error);
                    const failed = toSyncFailure(appError);
                    logger.warn('Sync combine failed', { error: describeError(appError), outcome: failed });
                    // FR-016: an account that cannot be reached is tried again with the back-off, which moves
                    // one step when its timer fires, as the `retry` effect's does (re-review 2026-12-05).
                    const again = isRetryable(failed)
                        ? timer(backoff(attempts.next(), config)).pipe(
                              mergeMap(() => {
                                  attempts.retried();
                                  return concat(of(syncActions.combineStarted()), run(accountId));
                              }),
                          )
                        : EMPTY;
                    return concat(of(syncActions.combineFailed({ error: failed })), again);
                }),
                takeUntil(store.select(selectSignedInAccountId).pipe(filter(id => id !== accountId))),
            );
        return actions$.pipe(
            ofType(syncActions.combineStarted),
            exhaustMap(() =>
                leader.isLeader$.pipe(
                    filter(isLeader => isLeader),
                    take(1),
                    concatLatestFrom(() => [store.select(selectOwner), store.select(selectSignedInAccountId)]),
                    mergeMap(([, owner, accountId]) => (owner !== null || accountId === null ? EMPTY : run(accountId))),
                ),
            ),
        );
    },
    { functional: true },
);

/**
 * FR-022 (plan «Effects» signOutCheck): asked before every sign-out while
 * sync runs. With changes of the signed-in owner still waiting, the user
 * chooses; waiting — the default — keeps the session and sends them now.
 */
const signOutCheck = createEffect(
    (
        checks: SignOutChecks = inject(SignOutChecks),
        store: Store = inject<Store>(Store),
        dialog: Pick<LazyDialog, 'confirm'> = inject(LazyDialog),
    ) => {
        return defer(() => {
            const unregister = checks.register(() =>
                store.select(selectSignOutView).pipe(
                    take(1),
                    switchMap(({ pending, isOwnersCopy }) => {
                        if (!isOwnersCopy || pending === 0) return of(true);
                        return confirmSignOut(dialog, pending).pipe(
                            tap(signsOut => {
                                if (!signsOut) store.dispatch(syncActions.syncRequested());
                            }),
                        );
                    }),
                ),
            );
            return NEVER.pipe(finalize(unregister));
        });
    },
    { functional: true, dispatch: false },
);

/**
 * FR-007, FR-015, FR-024, FR-027, «Open questions» 2 (plan «Effects» notify): one
 * polite notice per event. The quota notice is shown once until the quota
 * frees, across reloads and tabs (`quotaNoticeShown` in the meta), by the tab
 * the user sees while an image waits for the quota.
 */
const notify = createEffect(
    (
        actions$: Actions = inject<Actions>(Actions),
        storage: SyncStorage = inject(SyncStorage),
        notices: SyncNotices = inject(SyncNotices),
        annotationsConfig: AnnotationsConfig = inject(ANNOTATIONS_CONFIG),
        store: Store = inject<Store>(Store),
        pageReturn$: Observable<void> = inject(PAGE_RETURN),
        isVisible: () => boolean = inject(PAGE_VISIBLE),
        ids: ChangeIds = inject(ChangeIds),
        clock: SyncClock = inject(SyncClock),
        logger: AppLogger = inject(AppLogger),
    ) => {
        const maxPolygons = annotationsConfig.maxPolygonsPerImage;
        const setQuotaNotice = (shown: boolean): boolean => {
            const meta = storage.loadMeta();
            if (meta === null || meta.quotaNoticeShown === shown) return false;
            storage.saveMeta({ ...meta, quotaNoticeShown: shown });
            return true;
        };
        // QA 2026-12-05 BUG 1: the leading page combines, often in the background. The message waits in
        // storage for a page the user sees — this one when it is in front, else the first that is or
        // comes back — and is taken from there before it is said, so two pages do not both say it.
        const combined$ = merge(
            actions$.pipe(
                ofType(syncActions.combineFinished),
                map(({ summary }): CombineSummary | null => summary),
            ),
            merge(
                actions$.pipe(ofType(syncActions.metaChangedElsewhere)),
                storage.combinedNoticeChanges(),
                pageReturn$,
            ).pipe(map(() => null)),
        ).pipe(
            filter(() => isVisible()),
            map(own => {
                const stored = storage.takeCombinedNotice();
                return own ?? stored;
            }),
            filter((summary): summary is CombineSummary => summary !== null),
            map(summary =>
                SYNC_NOTICES.combined(
                    summary.phrasesAdded,
                    summary.imagesAdded,
                    summary.trimmed.map(image => image.title),
                    maxPolygons,
                ),
            ),
        );
        // Owner 2026-12-05 ("Yes, to the visible tab"): the leader pushes, often in the background, so what a
        // push did waits under keys of its own for a page the user sees — this one when it is in front, else
        // the first that is or comes back — and is taken from there before it is said, so it is said once.
        const left$ = merge(
            actions$.pipe(
                ofType(syncActions.pushSucceeded),
                filter(({ trimmed }) => trimmed.length > 0),
                map(({ trimmed }): SyncNotice => ({
                    id: ids.next(),
                    at: clock.now(),
                    kind: 'trimmed',
                    titles: trimmed.map(image => image.title ?? image.imageId),
                })),
            ),
            actions$.pipe(
                ofType(syncActions.changesRefused),
                map(({ count }): SyncNotice => ({ id: ids.next(), at: clock.now(), kind: 'refused', count })),
            ),
        ).pipe(
            tap(notice => {
                // Review 2026-12-05: a refused write stays in this page's memory — said here, if it comes to the front.
                if (!storage.saveNotice(notice)) {
                    logger.warn('A sync notice could not be stored for the page in front; only this page can say it', {
                        kind: notice.kind,
                        ...(notice.kind === 'refused' ? { count: notice.count } : { images: notice.titles.length }),
                    });
                }
            }),
        );
        const pushed$ = merge(left$, storage.noticeChanges(), pageReturn$).pipe(
            filter(() => isVisible()),
            mergeMap(() => from(storage.takeNotices())),
            map(notice =>
                notice.kind === 'refused'
                    ? SYNC_NOTICES.refused(notice.count)
                    : SYNC_NOTICES.trimmed(notice.titles, maxPolygons),
            ),
        );
        const quotaFreed$ = actions$.pipe(
            ofType(syncActions.pushSucceeded, syncActions.pageReceived),
            filter(({ quota }) => quota.annotatedImages < quota.limit),
            tap(() => setQuotaNotice(false)),
            ignoreElements(),
        );
        const gone$ = actions$.pipe(
            ofType(syncActions.deviceCopyRemoved),
            filter(({ reason }) => reason === 'account-deleted'),
            map(() => SYNC_NOTICES.accountGone),
        );
        // QA 2026-12-04 BUG 3: the tab that pushes is the leader, often in the background, so the tab in
        // front says it — any tab: every one follows the held count. Marked shown only once it is on screen.
        const overQuota$ = merge(store.select(syncFeature.selectHeld).pipe(distinctUntilChanged()), pageReturn$).pipe(
            concatLatestFrom(() => store.select(syncFeature.selectHeld)),
            filter(([, held]) => held > 0 && isVisible()),
            // Read only now: the session is the account feature's, asked for once something waits.
            concatLatestFrom(() => store.select(selectCanSync)),
            filter(([, canSync]) => canSync),
            filter(() => storage.loadMeta()?.quotaNoticeShown === false),
            exhaustMap(() => from(notices.show(SYNC_NOTICES.overQuota(MAX_ANNOTATED_IMAGES)))),
            tap(isShown => {
                if (isShown) setQuotaNotice(true);
            }),
            ignoreElements(),
        );
        return merge(
            merge(combined$, pushed$, quotaFreed$, gone$).pipe(tap(message => void notices.show(message))),
            overQuota$,
        );
    },
    { functional: true, dispatch: false },
);

/**
 * The effects of sync (ADR-0002, plan «Effects»). `start` comes last: the
 * others subscribe first, so none of them misses `started`.
 */
export const syncEffects = {
    reconcile,
    track,
    push,
    pull,
    applyInbox,
    askLeader,
    answerOtherTabs,
    retry,
    releaseHeld,
    combine: combineCopies,
    otherAccount,
    signOutCheck,
    notify,
    connectivity,
    status,
    followOtherTabs,
    start,
};
