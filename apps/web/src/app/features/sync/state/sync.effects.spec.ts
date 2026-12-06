import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DestroyRef, EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Actions } from '@ngrx/effects';
import { Action, provideState, provideStore, Store } from '@ngrx/store';
import { BehaviorSubject, firstValueFrom, Observable, of, Subject, Subscription, throwError } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { DeviceCopyGate } from '../../../core/auth/device-copy-gate';
import { SignOutChecks } from '../../../core/auth/sign-out-checks';
import { DEFAULT_SYNC_CONFIG, SYNC_CONFIG, SyncConfig } from '../../../core/config/sync-config.token';
import { createAppError } from '../../../core/error/app-error';
import { NETWORK_ONLINE } from '../../../core/lifecycle/online.token';
import { PAGE_RETURN } from '../../../core/lifecycle/page-return.token';
import { PAGE_VISIBLE } from '../../../core/lifecycle/page-visible.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { LazyDialog } from '../../../shared';
import { Account, accountActions, ACCOUNT_PROVIDERS } from '../../account';
import { annotationsActions, ANNOTATIONS_PROVIDERS, AnnotationsStorage, selectPersistable } from '../../annotations';
import { HISTORY_PROVIDERS, historyActions, HistoryStorage, selectAllEntries } from '../../search';
import { SyncDeviceCopy } from '../data/device-copy';
import { outboxCount } from '../data/outbox';
import { SyncLeader } from '../data/sync-leader';
import { SyncStorage } from '../data/sync-storage';
import { SyncApi } from '../data/sync.api';
import { OutboxEntry, SyncMeta } from '../data/sync.models';
import { PhraseRecord, PullResult, PushResult, SyncRecord, WireChange } from '../data/sync.schemas';
import { SYNC_GATE_PROVIDERS } from '../index';

import { SyncNotices } from './sync-notices';
import { syncActions } from './sync.actions';
import { OTHER_TABS_SETTLE_MS, syncEffects } from './sync.effects';
import { syncFeature, SyncState } from './sync.reducer';

const ACCOUNT: Account = {
    id: 'acc-1',
    email: 'ann@example.com',
    createdAt: '2026-12-01T00:00:00.000Z',
    lastSignInAt: '2026-12-04T00:00:00.000Z',
};
const OTHER: Account = { ...ACCOUNT, id: 'acc-2', email: 'bob@example.com' };
const QUOTA = { annotatedImages: 3, limit: 500 } as const;

/** What a fake account answers to one pull. */
function page(records: readonly SyncRecord[], cursor: number, hasMore = false): PullResult {
    return { records: [...records], cursor, hasMore, quota: QUOTA, serverTime: Date.now(), dataVersion: 1 };
}

/** The account applies every change and answers with no record (as it does for a clear). */
function appliedAll(changes: readonly WireChange[]): PushResult {
    return {
        results: changes.map(change => ({ id: change.id, outcome: 'applied' as const })),
        trimmed: [],
        quota: QUOTA,
        serverTime: Date.now(),
        dataVersion: 1,
    };
}

/** A scripted account behind `SyncApi`: every call is recorded and answered by the test. */
class FakeSyncApi {
    readonly pushes: { changes: readonly WireChange[]; sentAt: number }[] = [];
    readonly pulls: { since: number; limit: number }[] = [];
    answerPush: (changes: readonly WireChange[]) => Observable<PushResult> = changes => of(appliedAll(changes));
    answerPull: (since: number) => Observable<PullResult> = since => of(page([], since));

    push(changes: readonly WireChange[], sentAt: number): Observable<PushResult> {
        this.pushes.push({ changes, sentAt });
        return this.answerPush(changes);
    }

    pull(since: number, limit: number): Observable<PullResult> {
        this.pulls.push({ since, limit });
        return this.answerPull(since);
    }
}

interface Harness {
    readonly store: Store;
    readonly api: FakeSyncApi;
    readonly leader: BehaviorSubject<boolean>;
    /** Another tab asking this one to sync (FR-009, FR-019). */
    readonly asked: Subject<void>;
    /** This tab asking the leader to sync. */
    readonly askToSync: ReturnType<typeof vi.fn>;
    readonly pageReturn: Subject<void>;
    readonly online: BehaviorSubject<boolean>;
    readonly logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
    /** Everything the effects under test emitted, in order (each also dispatched, as the runner does). */
    readonly emitted: Action[];
    dispatch(...actions: Action[]): void;
    run(effect: () => Observable<Action>): void;
    /** A `dispatch: false` effect: subscribed, nothing dispatched. */
    watch(effect: () => Observable<unknown>): void;
    state(): Promise<SyncState>;
}

/**
 * The real store with the account, the two tier 1 domains and sync's state —
 * the effects under test read and change the same state the app does — and
 * fakes only at the edges: the account (`SyncApi`), the leader lock, the
 * network and the page lifecycle. Effects are run by hand, in the injector.
 */
function setUpHarness(config: Partial<SyncConfig> = {}, providers: (Provider | EnvironmentProviders)[] = []): Harness {
    const api = new FakeSyncApi();
    const leader = new BehaviorSubject(true);
    const asked = new Subject<void>();
    const askToSync = vi.fn();
    const pageReturn = new Subject<void>();
    const online = new BehaviorSubject(true);
    const logger = { warn: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
        providers: [
            provideStore(),
            provideHttpClient(),
            provideHttpClientTesting(),
            ACCOUNT_PROVIDERS,
            // As on the route: an account's copy waits for the session before the history shows it (FR-017).
            SYNC_GATE_PROVIDERS,
            HISTORY_PROVIDERS,
            ANNOTATIONS_PROVIDERS,
            provideState(syncFeature),
            { provide: SyncApi, useValue: api },
            {
                provide: SyncLeader,
                useValue: { isLeader$: leader.asObservable(), asked$: asked.asObservable(), askToSync },
            },
            { provide: PAGE_RETURN, useValue: pageReturn.asObservable() },
            { provide: NETWORK_ONLINE, useValue: online.asObservable() },
            { provide: SYNC_CONFIG, useValue: { ...DEFAULT_SYNC_CONFIG, ...config } },
            { provide: AppLogger, useValue: logger },
            ...providers,
        ],
    });
    const store = TestBed.inject(Store);
    TestBed.inject(Actions);
    const emitted: Action[] = [];
    const subscriptions: Subscription[] = [];
    TestBed.inject(DestroyRef).onDestroy(() => subscriptions.forEach(subscription => subscription.unsubscribe()));
    return {
        store,
        api,
        leader,
        asked,
        askToSync,
        pageReturn,
        online,
        logger,
        emitted,
        dispatch: (...actions) => actions.forEach(action => store.dispatch(action)),
        run: effect => {
            const effect$ = TestBed.runInInjectionContext(effect);
            subscriptions.push(
                effect$.subscribe(action => {
                    emitted.push(action);
                    store.dispatch(action);
                }),
            );
        },
        watch: effect => {
            subscriptions.push(TestBed.runInInjectionContext(effect).subscribe());
        },
        state: () => firstValueFrom(store.select(syncFeature.selectSyncState)),
    };
}

/** A signed-in session of `account`, as the account feature reports it. */
function signedIn(account: Account = ACCOUNT): Action {
    return accountActions.sessionConfirmed({ account });
}

const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const META: SyncMeta = {
    version: 1,
    owner: ACCOUNT.id,
    cursor: 7,
    phase: 'ready',
    status: { status: 'up-to-date' },
    lastSuccessAt: null,
    quotaNoticeShown: false,
};

function phraseRecord(phrase: string, useCount = 1): PhraseRecord {
    return { phrase, firstUsedAt: T0, lastUsedAt: T0, useCount, openCount: 0, lastMatchCount: 5 };
}

function phrasePut(n: number, phrase: string, madeAt = T0): OutboxEntry {
    return {
        accountId: ACCOUNT.id,
        itemKey: `phrase:${phrase}`,
        held: false,
        change: { op: 'phrase.put', id: uuid(n), madeAt, baseCursor: 7, phrase: phraseRecord(phrase) },
    };
}

/** The device copy belongs to the account signed in on this page, applied up to `cursor`. */
function own(h: Harness, cursor = 7): void {
    const storage = TestBed.inject(SyncStorage);
    h.dispatch(
        syncActions.started({ meta: { ...META, cursor }, outbox: outboxCount(storage.loadOutbox(), ACCOUNT.id) }),
        signedIn(),
    );
}

function remember(phrase: string): Action {
    return historyActions.remembered({ phrase, matchCount: 5, at: Date.now() });
}

/** The phrases the history storage holds — what the other tabs of the profile read (FR-019). */
function storedPhrases(): string[] {
    return TestBed.inject(HistoryStorage)
        .load()
        .map(entry => entry.phrase)
        .sort();
}

async function phrases(h: Harness): Promise<string[]> {
    const entries = await firstValueFrom(h.store.select(selectAllEntries));
    return entries.map(entry => entry.phrase).sort();
}

describe('sync effects', () => {
    let h: Harness;
    let storage: SyncStorage;

    beforeEach(() => {
        // A torn-down store completes its actions, which flushes the tier 1 debounced writes: start clean.
        localStorage.clear();
        vi.useFakeTimers({ now: T0 });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        localStorage.clear();
    });

    function setUp(config: Partial<SyncConfig> = {}): void {
        h = setUpHarness(config);
        storage = TestBed.inject(SyncStorage);
    }

    describe('track', () => {
        it('FR-001: without an owner nothing is recorded', () => {
            setUp();
            h.run(() => syncEffects.track());
            h.dispatch(remember('moon'));
            expect(storage.loadOutbox()).toEqual([]);
            expect(h.emitted).toEqual([]);
        });

        it('FR-008, FR-015: a change is queued for the owner with its time and the cursor its author had', () => {
            setUp();
            own(h, 7);
            h.run(() => syncEffects.track());
            h.dispatch(remember('moon'));
            expect(h.emitted).toEqual([syncActions.changesQueued({ outbox: { pending: 1, held: 0 } })]);
            const [entry] = storage.loadOutbox();
            expect(entry).toMatchObject({
                accountId: ACCOUNT.id,
                itemKey: 'phrase:moon',
                held: false,
                change: { op: 'phrase.put', madeAt: T0, baseCursor: 7, phrase: { phrase: 'moon', useCount: 1 } },
            });
        });

        it('FR-017 (changed 2026-12-04): while the copy is not shown yet — the session unknown — nothing is queued for its owner', () => {
            setUp();
            own(h);
            h.run(() => syncEffects.track());
            const gate = TestBed.inject(DeviceCopyGate);
            gate.hold();
            h.dispatch(remember('moon'));
            expect(storage.loadOutbox()).toEqual([]);
            gate.release();
            h.dispatch(remember('mars'));
            expect(storage.loadOutbox().map(entry => entry.itemKey)).toEqual(['phrase:mars']);
        });

        it('FR-008: clearing the history is one change, not one removal per phrase', () => {
            setUp();
            own(h);
            h.dispatch(remember('moon'), remember('mars rover'));
            h.run(() => syncEffects.track());
            h.dispatch(historyActions.cleared());
            expect(storage.loadOutbox().map(entry => entry.change.op)).toEqual(['history.clear']);
        });

        it('FR-008: what came from the account or another tab is never sent back', () => {
            setUp();
            own(h);
            h.run(() => syncEffects.track());
            h.dispatch(
                historyActions.remoteApplied({ upserts: [phraseRecord('venus')], removals: [] }),
                historyActions.hydrated({ entries: [] }),
                annotationsActions.hydrated({ images: [], polygons: [] }),
            );
            expect(storage.loadOutbox()).toEqual([]);
        });

        it('FR-020 (web review, 2026-12-04): a change the browser refuses to store is queued in memory and the state says storage is full', async () => {
            setUp();
            own(h);
            h.run(() => syncEffects.track());
            vi.spyOn(SyncStorage.prototype, 'putEntry').mockReturnValue(false);
            h.dispatch(remember('moon'));
            expect(h.emitted.at(-1)).toEqual(syncActions.storageRefused());
            expect((await h.state()).phase).toEqual({ status: 'failed', reason: 'storage-full', retryAt: null });
        });

        it('FR-013: an action that changes nothing the account keeps costs a reference check and queues nothing', () => {
            setUp();
            own(h);
            h.run(() => syncEffects.track());
            h.dispatch(historyActions.suggestionsToggled({ open: true }));
            expect(h.emitted).toEqual([]);
        });
    });

    describe('push', () => {
        it('FR-008: a burst of changes goes in one push within the delay; answered changes leave; a pull follows', () => {
            setUp();
            own(h);
            h.run(() => syncEffects.track());
            h.run(() => syncEffects.push());
            h.dispatch(remember('moon'), remember('mars rover'));
            vi.advanceTimersByTime(999);
            expect(h.api.pushes).toEqual([]);
            vi.advanceTimersByTime(1);
            expect(h.api.pushes).toHaveLength(1);
            expect(h.api.pushes[0]?.changes.map(change => change.op)).toEqual(['phrase.put', 'phrase.put']);
            expect(storage.loadOutbox()).toEqual([]);
            expect(h.emitted.map(action => action.type)).toEqual([
                syncActions.changesQueued.type,
                syncActions.changesQueued.type,
                syncActions.pushStarted.type,
                syncActions.pushSucceeded.type,
                syncActions.pullRequested.type,
            ]);
        });

        it('QA 2026-12-06 BUG 6 (PWA FR-019): offline, a change waits — nothing is sent, the state stays "waiting — offline"; it goes once the connection returns', async () => {
            setUp();
            own(h);
            h.run(() => syncEffects.track());
            h.run(() => syncEffects.push());
            h.run(() => syncEffects.pull());
            h.dispatch(syncActions.connectivityChanged({ online: false }));
            const pulled = h.api.pulls.length;
            h.dispatch(remember('moon'));
            h.dispatch(syncActions.syncRequested());
            vi.advanceTimersByTime(5_000);
            expect(h.api.pushes).toEqual([]);
            expect(h.api.pulls).toHaveLength(pulled);
            expect((await h.state()).phase).toEqual({ status: 'waiting', reason: 'offline' });
            h.dispatch(syncActions.connectivityChanged({ online: true }));
            expect(h.api.pushes).toHaveLength(1);
        });

        it('ADR-0009: only the newest change of an item is sent; the older one is dropped unsent', () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon', T0 - 10));
            storage.putEntry(phrasePut(2, 'moon', T0 - 5));
            own(h);
            h.run(() => syncEffects.push());
            h.dispatch(syncActions.syncRequested());
            expect(h.api.pushes[0]?.changes.map(change => change.id)).toEqual([uuid(2)]);
            expect(storage.loadOutbox()).toEqual([]);
        });

        it('a batch holds at most the configured number of changes; the rest follow at once', () => {
            setUp({ pushBatchSize: 2 });
            ['a1', 'a2', 'a3'].forEach((phrase, index) => storage.putEntry(phrasePut(index + 1, phrase, T0 + index)));
            own(h);
            h.run(() => syncEffects.push());
            h.dispatch(syncActions.syncRequested());
            expect(h.api.pushes.map(push => push.changes.length)).toEqual([2, 1]);
        });

        it('FR-017, FR-018: nothing is sent while the copy is not the signed-in account’s', () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }), signedIn(OTHER));
            h.run(() => syncEffects.push());
            h.dispatch(syncActions.syncRequested());
            expect(h.api.pushes).toEqual([]);
        });

        it('FR-017, FR-019: the moment the owner is signed in and this tab leads, what waits is sent', () => {
            setUp();
            h.leader.next(false);
            storage.putEntry(phrasePut(1, 'moon'));
            h.run(() => syncEffects.push());
            h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }));
            expect(h.api.pushes).toEqual([]);
            h.dispatch(signedIn());
            expect(h.api.pushes).toEqual([]);
            h.leader.next(true);
            expect(h.api.pushes).toHaveLength(1);
        });

        it('FR-019: a tab that does not lead sends nothing', () => {
            setUp();
            h.leader.next(false);
            storage.putEntry(phrasePut(1, 'moon'));
            own(h);
            h.run(() => syncEffects.push());
            h.dispatch(syncActions.syncRequested());
            expect(h.api.pushes).toEqual([]);
        });

        it('FR-027: a change refused for the quota stays on the device, held, and is not sent again', async () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            own(h);
            h.api.answerPush = changes =>
                of({
                    ...appliedAll(changes),
                    results: changes.map(change => ({ id: change.id, outcome: 'over-quota' as const })),
                    quota: { annotatedImages: 500, limit: 500 },
                });
            h.run(() => syncEffects.push());
            h.dispatch(syncActions.syncRequested());
            expect(storage.loadOutbox().map(entry => entry.held)).toEqual([true]);
            expect(await h.state()).toMatchObject({ pending: 1, held: 1 });
            h.dispatch(syncActions.syncRequested());
            expect(h.api.pushes).toHaveLength(1);
        });

        it('FR-015, FR-016: a failed push keeps the changes and says when it tries again', async () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            own(h);
            h.api.answerPush = () => throwError(() => createAppError('network.unavailable'));
            h.run(() => syncEffects.push());
            expect(h.emitted).toContainEqual(
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: T0 + 5_000 }),
            );
            expect(storage.loadOutbox()).toHaveLength(1);
            expect((await h.state()).phase).toEqual({ status: 'failed', reason: 'unavailable', retryAt: T0 + 5_000 });
        });

        it('FR-016 (web review, 2026-12-04): an answer about none of the changes sent is a logged failure, tried again later', () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            own(h);
            h.api.answerPush = () => of(appliedAll([{ ...phrasePut(2, 'mars').change }]));
            h.run(() => syncEffects.retry());
            h.run(() => syncEffects.push());
            expect(h.emitted).toContainEqual(
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: T0 + 5_000 }),
            );
            expect(h.logger.warn).toHaveBeenCalledWith('Sync push was answered without any of its changes', {
                sent: 1,
                answered: 1,
            });
            expect(storage.loadOutbox()).toHaveLength(1);
            expect(h.api.pushes).toHaveLength(1);
            expect(h.api.pulls).toEqual([]);
            vi.advanceTimersByTime(5_000);
            expect(h.api.pushes).toHaveLength(2);
        });

        it('security review of the API half, 2026-12-04: a push over the rate limit waits at least as long as the account asks', async () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            own(h);
            h.api.answerPush = () =>
                throwError(() =>
                    createAppError('network.unavailable', {
                        status: 429,
                        api: { apiCode: 'sync.too-many-pushes', fieldIssues: [], retryAfterSeconds: 30 },
                    }),
                );
            h.run(() => syncEffects.push());
            expect(h.emitted).toContainEqual(
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: T0 + 30_000 }),
            );
            expect((await h.state()).phase).toMatchObject({ status: 'failed', reason: 'unavailable' });
            expect(storage.loadOutbox()).toHaveLength(1);
        });

        /** The account refuses a batch: `validation.failed`, naming the fields it refused. */
        function refusedBy(...fields: string[]): ReturnType<typeof createAppError> {
            return createAppError('request.rejected', {
                status: 422,
                api: {
                    apiCode: 'validation.failed',
                    fieldIssues: fields.map(field => ({ field, message: 'refused' })),
                },
            });
        }

        it('QA 2026-12-05 re-test 2 BUG 2, FR-015: a change the account refuses (422) leaves the queue; the rest of its batch is sent again and a pull follows', async () => {
            setUp();
            storage.putEntry(phrasePut(1, 'venus', T0 - 10));
            storage.putEntry(phrasePut(2, 'mimas', T0 - 5));
            own(h);
            let answers = 0;
            h.api.answerPush = changes =>
                answers++ === 0 ? throwError(() => refusedBy('changes.0.madeAt')) : of(appliedAll(changes));
            h.run(() => syncEffects.push());
            h.dispatch(syncActions.syncRequested());
            expect(h.api.pushes.map(push => push.changes.map(change => change.id))).toEqual([
                [uuid(1), uuid(2)],
                [uuid(2)],
            ]);
            expect(storage.loadOutbox()).toEqual([]);
            expect(h.emitted.map(action => action.type)).toEqual([
                syncActions.pushStarted.type,
                syncActions.changesRefused.type,
                syncActions.pushStarted.type,
                syncActions.pushSucceeded.type,
                syncActions.pullRequested.type,
            ]);
            expect(h.emitted).toContainEqual(syncActions.changesRefused({ count: 1, outbox: { pending: 1, held: 0 } }));
            expect(h.logger.warn).toHaveBeenCalledWith('Sync push: the account refused changes; they left the queue', {
                refused: 1,
                fields: ['changes.0.madeAt'],
            });
            expect((await h.state()).phase).toEqual({ status: 'sending' });
        });

        it('review 2026-12-05, ADR-0009: after a refusal, a change made pointless meanwhile by a newer one of its item leaves the queue too', () => {
            setUp();
            storage.putEntry(phrasePut(1, 'venus', T0 - 10));
            storage.putEntry(phrasePut(2, 'mimas', T0 - 5));
            own(h);
            h.api.answerPush = () => {
                // While the push is out, mimas changes again; that change waits for the quota (held).
                storage.putEntry({ ...phrasePut(3, 'mimas', T0 + 5), held: true });
                return throwError(() => refusedBy('changes.0.madeAt'));
            };
            h.run(() => syncEffects.push());
            expect(storage.loadOutbox().map(entry => entry.change.id)).toEqual([uuid(3)]);
            expect(h.emitted).toContainEqual(syncActions.changesRefused({ count: 1, outbox: { pending: 1, held: 1 } }));
        });

        it('QA 2026-12-05 re-test 2 BUG 2, FR-015 (owner 2026-12-05: «Stopped — reload»): a refusal that names no change of the batch drops nothing; sync stops with a request to reload', async () => {
            setUp({ pushBatchSize: 2 });
            ['a1', 'a2', 'a3'].forEach((phrase, index) => storage.putEntry(phrasePut(index + 1, phrase, T0 + index)));
            own(h);
            h.api.answerPush = () => throwError(() => refusedBy());
            h.run(() => syncEffects.push());
            expect(h.api.pushes).toHaveLength(1);
            expect(h.emitted).toContainEqual(
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'rejected' }, retryAt: null }),
            );
            expect(h.emitted.map(action => action.type)).not.toContain(syncActions.changesRefused.type);
            expect(storage.loadOutbox()).toHaveLength(3);
            expect((await h.state()).phase).toEqual({ status: 'failed', reason: 'rejected', retryAt: null });
        });

        it('FR-015: coming back online or to the page sends what waits at once', () => {
            setUp();
            own(h);
            h.run(() => syncEffects.push());
            storage.putEntry(phrasePut(1, 'moon'));
            h.dispatch(syncActions.connectivityChanged({ online: true }));
            storage.putEntry(phrasePut(2, 'mars'));
            h.pageReturn.next();
            expect(h.api.pushes).toHaveLength(2);
        });

        it("FR-015 (owner 2026-12-04: the 10 s count from the device's own network returning), FR-016: the account back while the device stayed online is found at the next back-off retry; the network returning sends at once", () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            let isReachable = false;
            h.api.answerPush = changes =>
                isReachable ? of(appliedAll(changes)) : throwError(() => createAppError('network.unavailable'));
            h.run(() => syncEffects.retry());
            h.run(() => syncEffects.push());
            own(h);
            expect(h.api.pushes).toHaveLength(1);

            // The account service is back; the device never went offline, so no online event says so.
            isReachable = true;
            vi.advanceTimersByTime(4_999);
            expect(h.api.pushes).toHaveLength(1);
            vi.advanceTimersByTime(1);
            expect(h.api.pushes).toHaveLength(2);
            expect(storage.loadOutbox()).toEqual([]);

            // The device's own connection returning: sent at once, well within 10 s.
            storage.putEntry(phrasePut(2, 'mars'));
            h.online.next(false);
            h.dispatch(syncActions.connectivityChanged({ online: false }));
            h.dispatch(syncActions.connectivityChanged({ online: true }));
            expect(h.api.pushes).toHaveLength(3);
        });
    });

    describe('pull', () => {
        it('FR-009: pulls page by page from the cursor; the records wait in the inbox', async () => {
            setUp();
            own(h, 7);
            const moon: SyncRecord = {
                seq: 8,
                kind: 'phrase',
                key: 'moon',
                removed: false,
                phrase: phraseRecord('moon'),
            };
            const mars: SyncRecord = { seq: 10, kind: 'phrase', key: 'mars', removed: true };
            h.api.answerPull = since => of(since === 7 ? page([moon], 9, true) : page([mars], 10));
            // Opening the app with the owner signed in is the first moment to pull.
            h.run(() => syncEffects.pull());
            expect(h.api.pulls.map(pull => pull.since)).toEqual([7, 9]);
            expect(await h.state()).toMatchObject({ inbox: [moon, mars], inboxCursor: 10, cursor: 7 });
            expect((await h.state()).phase).toEqual({ status: 'up-to-date' });
        });

        it('FR-009: opening the app, returning to the page, reconnecting and every push pull', () => {
            setUp();
            own(h);
            h.run(() => syncEffects.pull());
            h.pageReturn.next();
            h.dispatch(syncActions.connectivityChanged({ online: true }), syncActions.pullRequested());
            // Opening, returning, reconnecting, after a push.
            expect(h.api.pulls).toHaveLength(4);
        });

        it('FR-026: a page this version cannot read stops sync with a request to reload; the cursor stays', async () => {
            setUp();
            own(h, 7);
            h.api.answerPull = () => throwError(() => createAppError('response.invalid'));
            h.run(() => syncEffects.pull());
            const state = await h.state();
            expect(state.phase).toEqual({ status: 'failed', reason: 'unreadable', retryAt: null });
            expect(state.cursor).toBe(7);
        });

        it('FR-009: a pull asked for while one runs runs once more after it, not once per ask', () => {
            setUp();
            own(h);
            const first = new Subject<PullResult>();
            h.api.answerPull = since => (h.api.pulls.length === 1 ? first : of(page([], since)));
            h.run(() => syncEffects.pull());
            h.dispatch(syncActions.syncRequested(), syncActions.pullRequested(), syncActions.pullRequested());
            expect(h.api.pulls).toHaveLength(1);
            first.next(page([], 7));
            first.complete();
            expect(h.api.pulls).toHaveLength(2);
        });
    });

    describe('applyInbox', () => {
        const moon: SyncRecord = {
            seq: 8,
            kind: 'phrase',
            key: 'moon',
            removed: false,
            phrase: phraseRecord('moon', 4),
        };

        it('FR-009, FR-011: the records reach the stores and the cursor moves past them', async () => {
            setUp();
            own(h, 7);
            h.run(() => syncEffects.applyInbox());
            h.dispatch(syncActions.pageReceived({ records: [moon], cursor: 9, hasMore: false, quota: QUOTA, at: T0 }));
            expect(await phrases(h)).toEqual(['moon']);
            expect(await h.state()).toMatchObject({ cursor: 9, inbox: [], inboxCursor: null });
        });

        it('FR-010: while a gesture is under way the records wait; they land as it ends, before its fact', async () => {
            setUp();
            own(h, 7);
            h.run(() => syncEffects.applyInbox());
            h.dispatch(
                annotationsActions.gestureChanged({ active: true }),
                syncActions.pageReceived({ records: [moon], cursor: 9, hasMore: false, quota: QUOTA, at: T0 }),
            );
            expect(await phrases(h)).toEqual([]);
            h.dispatch(annotationsActions.gestureChanged({ active: false }));
            expect(await phrases(h)).toEqual(['moon']);
            expect(h.emitted.map(action => action.type)).toEqual([
                historyActions.remoteHeld.type,
                syncActions.inboxStored.type,
                historyActions.remoteApplied.type,
                syncActions.inboxApplied.type,
            ]);
        });

        it('FR-010 (changed 2026-12-04), FR-019: a busy leader stores the records for the other tabs and moves the cursor at once; only what it shows waits', async () => {
            setUp();
            own(h, 7);
            h.run(() => syncEffects.applyInbox());
            h.dispatch(
                historyActions.suggestionsToggled({ open: true }),
                syncActions.pageReceived({ records: [moon], cursor: 9, hasMore: false, quota: QUOTA, at: T0 }),
            );
            vi.advanceTimersByTime(1_000);
            expect(storedPhrases()).toEqual(['moon']);
            expect(await h.state()).toMatchObject({ cursor: 9, inbox: [moon] });
            expect(await phrases(h)).toEqual([]);

            // A change the user makes meanwhile is stored with the held records, never over them.
            h.dispatch(remember('mars'));
            vi.advanceTimersByTime(1_000);
            expect(storedPhrases()).toEqual(['mars', 'moon']);
            expect(await phrases(h)).toEqual(['mars']);

            h.dispatch(historyActions.suggestionsToggled({ open: false }));
            expect(await phrases(h)).toEqual(['mars', 'moon']);
            expect(await h.state()).toMatchObject({ cursor: 9, inbox: [] });
            vi.advanceTimersByTime(1_000);
            expect(storedPhrases()).toEqual(['mars', 'moon']);
        });

        it('FR-010 (changed 2026-12-04): a polygon from the account is stored during a gesture and shown as it ends', async () => {
            setUp();
            own(h, 7);
            h.run(() => syncEffects.applyInbox());
            const image: SyncRecord = {
                seq: 8,
                kind: 'image',
                key: 'img-1',
                image: { id: 'img-1', frameWidth: 640, frameHeight: 480 },
            };
            const polygon: SyncRecord = {
                seq: 9,
                kind: 'polygon',
                key: 'p-1',
                removed: false,
                polygon: {
                    id: 'p-1',
                    imageId: 'img-1',
                    vertices: [
                        { x: 0, y: 0 },
                        { x: 10, y: 0 },
                        { x: 0, y: 10 },
                    ],
                    rotation: 0,
                    colorIndex: 0,
                    order: 0,
                    createdAt: T0,
                    changedAt: T0,
                },
            };
            h.dispatch(
                annotationsActions.gestureChanged({ active: true }),
                syncActions.pageReceived({
                    records: [image, polygon],
                    cursor: 9,
                    hasMore: false,
                    quota: QUOTA,
                    at: T0,
                }),
            );
            vi.advanceTimersByTime(1_000);
            expect(
                TestBed.inject(AnnotationsStorage)
                    .load()
                    .polygons.map(stored => stored.id),
            ).toEqual(['p-1']);
            expect((await firstValueFrom(h.store.select(selectPersistable))).polygons).toEqual([]);
            expect((await h.state()).cursor).toBe(9);

            h.dispatch(annotationsActions.gestureChanged({ active: false }));
            expect((await firstValueFrom(h.store.select(selectPersistable))).polygons.map(shown => shown.id)).toEqual([
                'p-1',
            ]);
        });

        it('FR-010: the open suggestions hold records back the same way', async () => {
            setUp();
            own(h, 7);
            h.run(() => syncEffects.applyInbox());
            h.dispatch(
                historyActions.suggestionsToggled({ open: true }),
                syncActions.pageReceived({ records: [moon], cursor: 9, hasMore: false, quota: QUOTA, at: T0 }),
            );
            expect(await phrases(h)).toEqual([]);
            h.dispatch(historyActions.suggestionsToggled({ open: false }));
            expect(await phrases(h)).toEqual(['moon']);
        });

        it('FR-011: an item with a change of this device still waiting is left to the push', async () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            own(h, 7);
            h.run(() => syncEffects.applyInbox());
            h.dispatch(syncActions.pageReceived({ records: [moon], cursor: 9, hasMore: false, quota: QUOTA, at: T0 }));
            expect(await phrases(h)).toEqual([]);
            expect((await h.state()).cursor).toBe(9);
        });
    });

    describe('tabs (QA 2026-12-04 BUG 1)', () => {
        it('FR-009, FR-019: a tab that does not lead asks the leader to sync when it opens and each time it comes back', () => {
            setUp();
            h.leader.next(false);
            h.watch(() => syncEffects.askLeader());
            h.run(() => syncEffects.push());
            h.run(() => syncEffects.pull());
            own(h);
            expect(h.askToSync).toHaveBeenCalledTimes(1);
            h.pageReturn.next();
            expect(h.askToSync).toHaveBeenCalledTimes(2);
            // It never talks to the account itself: one tab sends (FR-019).
            expect([h.api.pushes.length, h.api.pulls.length]).toEqual([0, 0]);
        });

        it('FR-009, FR-019: the leader does not ask anyone, and a tab without the owner signed in does not ask', () => {
            setUp();
            h.watch(() => syncEffects.askLeader());
            own(h);
            h.pageReturn.next();
            expect(h.askToSync).not.toHaveBeenCalled();

            TestBed.resetTestingModule();
            localStorage.clear();
            setUp();
            h.leader.next(false);
            h.watch(() => syncEffects.askLeader());
            h.pageReturn.next();
            expect(h.askToSync).not.toHaveBeenCalled();
        });

        it('FR-009, FR-019: asked by another tab, the leader pushes what waits and pulls at once; a follower ignores it', () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            h.leader.next(false);
            h.run(() => syncEffects.answerOtherTabs());
            h.run(() => syncEffects.push());
            h.run(() => syncEffects.pull());
            own(h);
            h.asked.next();
            expect([h.api.pushes.length, h.api.pulls.length]).toEqual([0, 0]);

            h.leader.next(true);
            storage.putEntry(phrasePut(2, 'mars'));
            const before = [h.api.pushes.length, h.api.pulls.length];
            h.asked.next();
            expect(h.api.pushes.length).toBe((before[0] ?? 0) + 1);
            expect(h.api.pulls.length).toBeGreaterThan(before[1] ?? 0);
        });
    });

    describe('retry', () => {
        it('QA 2026-12-04 BUG 2, FR-016: with the account out of reach the waits are 5, 10, 20, 40, 80, 160 s, then 5 min — one step per retry, though the push and the pull both fail', () => {
            setUp();
            storage.putEntry(phrasePut(1, 'moon'));
            h.api.answerPush = () => throwError(() => createAppError('network.unavailable'));
            h.api.answerPull = () => throwError(() => createAppError('network.unavailable'));
            h.run(() => syncEffects.retry());
            h.run(() => syncEffects.push());
            h.run(() => syncEffects.pull());
            // The app opens with the owner signed in: a push and a pull, both failing.
            own(h);
            expect([h.api.pushes.length, h.api.pulls.length]).toEqual([1, 1]);
            const waits: number[] = [];
            for (let retry = 0; retry < 8; retry += 1) {
                const pushes = h.api.pushes.length;
                let waited = 0;
                while (h.api.pushes.length === pushes && waited <= 600_000) {
                    vi.advanceTimersByTime(1_000);
                    waited += 1_000;
                }
                expect(h.api.pulls).toHaveLength(h.api.pushes.length);
                waits.push(waited / 1_000);
            }
            expect(waits).toEqual([5, 10, 20, 40, 80, 160, 300, 300]);
        });

        it('FR-016: a failure is tried again when its wait is over; a success or a reconnection cancels the wait', () => {
            const scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
            scheduler.run(({ hot, expectObservable }) => {
                const failedUntil = (retryAt: number): Action =>
                    syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt });
                const actions$ = hot('a 9ms b 2ms s 9ms c', {
                    a: failedUntil(5),
                    b: syncActions.pullFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: 30 }),
                    s: syncActions.pageReceived({ records: [], cursor: 1, hasMore: false, quota: QUOTA, at: 0 }),
                    c: failedUntil(25),
                });
                const effect$ = TestBed.runInInjectionContext(() =>
                    syncEffects.retry(new Actions(actions$), () => scheduler.now()),
                );
                expectObservable(effect$).toBe('----- r 19ms r', { r: syncActions.syncRequested() });
            });
        });

        it('QA 2026-12-05 BUG 3, FR-016: a pull that succeeds while a throttled push waits does not cancel its retry', () => {
            const scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('p 9ms s', {
                    p: syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: 23 }),
                    s: syncActions.pageReceived({ records: [], cursor: 1, hasMore: false, quota: QUOTA, at: 0 }),
                });
                const effect$ = TestBed.runInInjectionContext(() =>
                    syncEffects.retry(new Actions(actions$), () => scheduler.now()),
                );
                expectObservable(effect$).toBe('23ms r', { r: syncActions.syncRequested() });
            });
        });

        it('FR-016: a failure that needs the user is not retried', () => {
            const scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('f', {
                    f: syncActions.pullFailed({ error: { kind: 'failed', reason: 'unreadable' }, retryAt: null }),
                });
                expectObservable(
                    TestBed.runInInjectionContext(() =>
                        syncEffects.retry(new Actions(actions$), () => scheduler.now()),
                    ),
                ).toBe('');
            });
        });
    });

    describe('releaseHeld', () => {
        it('FR-027: once the account holds fewer annotated images than it may, held changes are released and sent', async () => {
            setUp();
            storage.putEntry({ ...phrasePut(1, 'moon'), held: true });
            own(h);
            h.run(() => syncEffects.releaseHeld());
            h.dispatch(
                syncActions.pageReceived({
                    records: [],
                    cursor: 7,
                    hasMore: false,
                    quota: { annotatedImages: 499, limit: 500 },
                    at: T0,
                }),
            );
            expect(storage.loadOutbox().map(entry => entry.held)).toEqual([false]);
            expect(h.emitted).toEqual([syncActions.outboxChanged({ outbox: { pending: 1, held: 0 } })]);
            expect(await h.state()).toMatchObject({ pending: 1, held: 0 });
        });
    });

    describe('status', () => {
        it('FR-015, FR-020: what the browser says about the network is followed', async () => {
            setUp();
            own(h);
            h.run(() => syncEffects.connectivity());
            h.online.next(false);
            expect((await h.state()).phase).toEqual({ status: 'waiting', reason: 'offline' });
        });

        it('FR-019, FR-020: the leader writes the owner, the cursor and the state for a reload and the other tabs', () => {
            setUp();
            h.watch(() => syncEffects.status());
            own(h, 12);
            h.dispatch(syncActions.pullStarted());
            expect(storage.loadMeta()).toMatchObject({ owner: ACCOUNT.id, cursor: 12, status: { status: 'sending' } });
        });

        it('FR-019, FR-020 (re-review 2026-12-05): the meta is written only when what it says changes, not after every action', () => {
            setUp();
            const saves = vi.spyOn(SyncStorage.prototype, 'saveMeta');
            const reads = vi.spyOn(SyncStorage.prototype, 'loadMeta');
            h.watch(() => syncEffects.status());
            own(h, 12);
            h.dispatch(syncActions.pullStarted());
            const [saved, read] = [saves.mock.calls.length, reads.mock.calls.length];
            // Same owner, cursor, state and last success: nothing to write, and the stored meta is not read either.
            h.dispatch(syncActions.pushStarted(), syncActions.pullStarted(), syncActions.pullRequested());
            expect(saves.mock.calls.length).toBe(saved);
            expect(reads.mock.calls.length).toBe(read);

            h.dispatch(syncActions.inboxApplied({ cursor: 13 }));
            expect(saves.mock.calls.length).toBe(saved + 1);
            expect(storage.loadMeta()).toMatchObject({ cursor: 13 });
            const retryAt = Date.now() + 5_000;
            h.dispatch(syncActions.pullFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt }));
            h.dispatch(syncActions.pullFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt }));
            expect(saves.mock.calls.length).toBe(saved + 2);
            h.dispatch(
                syncActions.pullFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: retryAt + 1 }),
            );
            expect(saves.mock.calls.length).toBe(saved + 3);
            expect(storage.loadMeta()?.status).toEqual({
                status: 'failed',
                reason: 'unavailable',
                retryAt: retryAt + 1,
            });
        });

        it('FR-020 (web review, 2026-12-04): a meta the browser refuses is said once, not once per action', () => {
            setUp();
            vi.spyOn(SyncStorage.prototype, 'saveMeta').mockReturnValue(false);
            h.run(() => syncEffects.status());
            own(h, 12);
            h.dispatch(syncActions.pullStarted(), syncActions.pushStarted());
            expect(h.emitted).toEqual([syncActions.storageRefused()]);
        });

        it('FR-019: a tab that does not lead writes nothing', () => {
            setUp();
            h.leader.next(false);
            h.watch(() => syncEffects.status());
            own(h, 12);
            h.dispatch(syncActions.pullStarted());
            expect(storage.loadMeta()).toBeNull();
        });

        it("FR-019: another tab's meta and queued changes are followed", async () => {
            setUp();
            own(h);
            h.run(() => syncEffects.followOtherTabs());
            storage.saveMeta({ ...META, cursor: 30, status: { status: 'sending' } });
            window.dispatchEvent(
                new StorageEvent('storage', { key: 'nasa-search.sync.v1', storageArea: localStorage }),
            );
            expect(await h.state()).toMatchObject({ cursor: 30, phase: { status: 'sending' } });
            storage.putEntry(phrasePut(1, 'moon'));
            window.dispatchEvent(
                new StorageEvent('storage', {
                    key: `nasa-search.sync.v1.outbox.${uuid(1)}`,
                    storageArea: localStorage,
                }),
            );
            vi.advanceTimersByTime(OTHER_TABS_SETTLE_MS);
            expect(await h.state()).toMatchObject({ pending: 1 });
        });
    });

    describe('start', () => {
        it('FR-015: the stored meta and the queued changes of the owner are read when sync starts', async () => {
            setUp();
            storage.saveMeta(META);
            storage.putEntry(phrasePut(1, 'moon'));
            h.run(() => syncEffects.start());
            expect(await h.state()).toMatchObject({ owner: ACCOUNT.id, cursor: 7, pending: 1 });
        });
    });

    describe('T423: the session, combining and notices', () => {
        let answers: boolean[];
        let dialogs: { title: string; message?: string; cancelLabel?: string; confirmLabel?: string }[];
        let notices: string[];
        /** Whether the snack bar opened (FR-027: the quota notice is marked shown only then). */
        let isNoticeShown: boolean;
        /** Whether this page is the one in front (FR-027: only a page the user sees tells the quota). */
        let isVisible: boolean;

        function setUpWithDialogs(config: Partial<SyncConfig> = {}): void {
            answers = [];
            dialogs = [];
            notices = [];
            isNoticeShown = true;
            isVisible = true;
            const dialog: Pick<LazyDialog, 'confirm'> = {
                confirm: data => {
                    dialogs.push(data);
                    return of(answers.shift() ?? false);
                },
            };
            h = setUpHarness(config, [
                { provide: LazyDialog, useValue: dialog },
                {
                    provide: SyncNotices,
                    useValue: {
                        show: (message: string): Promise<boolean> => {
                            notices.push(message);
                            return Promise.resolve(isNoticeShown);
                        },
                    },
                },
                { provide: PAGE_VISIBLE, useValue: () => isVisible },
            ]);
            storage = TestBed.inject(SyncStorage);
        }

        function storedHistory(): string | null {
            return localStorage.getItem('nasa-search.history.v1');
        }

        describe('reconcile', () => {
            it('FR-005: a device with data made without an account starts combining when it signs in', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                h.run(() => syncEffects.reconcile());
                h.dispatch(syncActions.started({ meta: null, outbox: { pending: 0, held: 0 } }), signedIn());
                expect(h.emitted).toEqual([syncActions.combineStarted()]);
                expect((await h.state()).phase).toEqual({ status: 'combining' });
            });

            it('an empty device takes the account as its own and pulls it whole', async () => {
                setUpWithDialogs();
                h.run(() => syncEffects.reconcile());
                h.run(() => syncEffects.pull());
                h.dispatch(syncActions.started({ meta: null, outbox: { pending: 0, held: 0 } }), signedIn());
                expect(h.emitted[0]).toEqual(syncActions.ownerAdopted({ accountId: ACCOUNT.id }));
                expect(h.api.pulls.map(pull => pull.since)).toEqual([0]);
                expect((await h.state()).owner).toBe(ACCOUNT.id);
            });

            it('FR-018: another account signing in over this copy is asked first; the default keeps the copy', () => {
                setUpWithDialogs();
                storage.putEntry(phrasePut(1, 'moon'));
                h.run(() => syncEffects.reconcile());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }), signedIn(OTHER));
                expect(dialogs).toEqual([
                    expect.objectContaining({
                        message: expect.stringMatching(
                            /another account's data; its 1 change not sent yet will be lost/i,
                        ),
                        cancelLabel: 'Cancel',
                        confirmLabel: 'Continue',
                    }),
                ]);
                expect(h.emitted).toEqual([syncActions.otherAccountCancelled()]);
            });

            it('FR-021, SC-010: signing out removes the copy, its changes and the meta; the stores show a device never used', async () => {
                setUpWithDialogs();
                storage.saveMeta(META);
                storage.putEntry(phrasePut(1, 'moon'));
                h.dispatch(remember('moon'));
                vi.advanceTimersByTime(1_000);
                expect(storedHistory()).not.toBeNull();
                h.run(() => syncEffects.reconcile());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }), signedIn());
                h.dispatch(accountActions.signedOut());
                expect(h.emitted.at(-1)).toEqual(syncActions.deviceCopyRemoved({ reason: 'signed-out' }));
                expect(await phrases(h)).toEqual([]);
                expect(storage.loadOutbox()).toEqual([]);
                expect(storage.loadMeta()).toBeNull();
                expect(storedHistory()).toBeNull();
                expect((await h.state()).owner).toBeNull();
            });

            it.each(['signed-out-elsewhere', 'deleted-elsewhere'] as const)(
                'FR-021, accounts FR-016 (owner 2026-12-05: "Text about the deletion, data as is"): the session absent here as %s is handled as a sign-out elsewhere — the copy goes as on sign-out',
                reason => {
                    setUpWithDialogs();
                    storage.saveMeta(META);
                    storage.putEntry(phrasePut(1, 'moon'));
                    h.run(() => syncEffects.reconcile());
                    h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }), signedIn());
                    h.dispatch(
                        accountActions.sessionChangedElsewhere({ ended: null }),
                        accountActions.sessionAbsent({ reason }),
                    );
                    expect(h.emitted.at(-1)).toEqual(syncActions.deviceCopyRemoved({ reason: 'signed-out' }));
                    expect(storage.loadOutbox()).toEqual([]);
                },
            );

            it('accounts FR-016: deleted here by password leaves no data; by email the copy stays without an account', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                storage.saveMeta(META);
                h.run(() => syncEffects.reconcile());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 0, held: 0 } }), signedIn());
                h.dispatch(accountActions.accountDeleted({ way: 'email' }));
                expect(h.emitted.at(-1)).toEqual(syncActions.ownerReleased());
                expect(await phrases(h)).toEqual(['moon']);
                expect(storage.loadMeta()).toBeNull();
            });

            it('PWA FR-024 (changed 2026-12-06): signing out after a start that never reached the account removes the copy too', async () => {
                setUpWithDialogs();
                storage.saveMeta(META);
                storage.putEntry(phrasePut(1, 'moon'));
                h.dispatch(remember('moon'));
                h.run(() => syncEffects.reconcile());
                h.dispatch(
                    syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }),
                    accountActions.sessionCheckFailed({
                        error: { reason: 'unavailable', message: 'x', fieldIssues: [], retryAfterSeconds: null },
                    }),
                );
                h.dispatch(accountActions.signedOut());
                expect(h.emitted.at(-1)).toEqual(syncActions.deviceCopyRemoved({ reason: 'signed-out' }));
                expect(await phrases(h)).toEqual([]);
                expect(storage.loadOutbox()).toEqual([]);
            });

            it('accounts FR-016: deleted here by password removes the copy as a sign-out does', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                h.run(() => syncEffects.reconcile());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 0, held: 0 } }), signedIn());
                h.dispatch(accountActions.accountDeleted({ way: 'password' }));
                expect(h.emitted.at(-1)).toEqual(syncActions.deviceCopyRemoved({ reason: 'signed-out' }));
                expect(await phrases(h)).toEqual([]);
            });

            it('FR-024: an account deleted elsewhere discards the waiting changes, removes the copy and says why', async () => {
                setUpWithDialogs();
                storage.putEntry(phrasePut(1, 'moon'));
                h.run(() => syncEffects.reconcile());
                h.watch(() => syncEffects.notify());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }), signedIn());
                h.dispatch(accountActions.sessionLost({ reason: 'account-deleted' }));
                expect(storage.loadOutbox()).toEqual([]);
                expect((await h.state()).owner).toBeNull();
                expect(notices).toEqual(['This account no longer exists; its data was removed from this device.']);
            });

            it('FR-017 (changed 2026-12-04): an expired session hides the copy; nothing is queued for the owner meanwhile and what is made stays on the device', async () => {
                setUpWithDialogs();
                storage.saveMeta(META);
                storage.putEntry(phrasePut(1, 'moon'));
                h.run(() => syncEffects.reconcile());
                h.run(() => syncEffects.track());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }), signedIn());
                // Shown and queued, not yet written by the history's debounce: what the page shows is kept.
                h.dispatch(remember('mars'));
                h.dispatch(accountActions.sessionLost({ reason: 'session-expired' }));
                expect(await phrases(h)).toEqual([]);
                expect(storedHistory()).toBeNull();
                expect(storage.loadMeta()?.hidden).toMatchObject({ owner: ACCOUNT.id, cursor: 7 });
                expect(storage.loadMeta()?.hidden?.history).toContain('mars');
                expect(await h.state()).toMatchObject({
                    owner: null,
                    pending: 2,
                    phase: { status: 'failed', reason: 'session-expired', retryAt: null },
                });

                h.dispatch(remember('venus'));
                vi.advanceTimersByTime(1_000);
                expect(storage.loadOutbox()).toHaveLength(2);
                expect(storedHistory()).toContain('venus');
            });

            /** The owner's copy (mars) stored, a change waiting, and the session found expired. */
            async function hiddenOwnersCopy(): Promise<void> {
                storage.saveMeta(META);
                storage.putEntry(phrasePut(1, 'moon'));
                h.dispatch(remember('mars'));
                vi.advanceTimersByTime(1_000);
                h.run(() => syncEffects.reconcile());
                h.run(() => syncEffects.push());
                h.watch(() => syncEffects.notify());
                h.dispatch(
                    syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }),
                    accountActions.sessionAbsent({ reason: 'session-expired' }),
                );
                expect(await phrases(h)).toEqual([]);
            }

            it('FR-017: the same account back — its copy returns as it was and the waiting changes are sent', async () => {
                setUpWithDialogs();
                await hiddenOwnersCopy();
                expect(h.api.pushes).toEqual([]);
                h.dispatch(accountActions.signInSucceeded({ account: ACCOUNT, returnUrl: null }));
                expect(await phrases(h)).toEqual(['mars']);
                expect(h.api.pushes).toHaveLength(1);
                expect(h.api.pushes[0]?.changes.map(change => change.id)).toEqual([uuid(1)]);
                expect(storage.loadMeta()).toMatchObject({ owner: ACCOUNT.id, cursor: 7 });
                expect(storage.loadMeta()?.hidden).toBeUndefined();
                expect(notices).toEqual([]);
            });

            it('FR-017, FR-020 (re-review 2026-12-05): a copy the browser cannot set aside stays in place, not shown, and storage full is said; signing in again shows it', async () => {
                setUpWithDialogs();
                const refusal = vi.spyOn(storage, 'replaceMeta').mockReturnValue(false);
                await hiddenOwnersCopy();
                expect(h.emitted.map(action => action.type)).toContain(syncActions.storageRefused.type);
                expect((await h.state()).phase).toEqual({ status: 'failed', reason: 'storage-full', retryAt: null });
                expect(storage.loadMeta()).toMatchObject({ owner: ACCOUNT.id, cursor: 7 });
                expect(storage.loadMeta()?.hidden).toBeUndefined();
                expect(storedHistory()).toContain('mars');

                // Nothing needs writing to show it again: the owner back, the copy in place is followed.
                refusal.mockRestore();
                h.dispatch(accountActions.signInSucceeded({ account: ACCOUNT, returnUrl: null }));
                expect(await phrases(h)).toEqual(['mars']);
                expect(await h.state()).toMatchObject({ owner: ACCOUNT.id });
                expect((await h.state()).phase).not.toMatchObject({ reason: 'storage-full' });
            });

            it('FR-017, FR-005, FR-007: what was made meanwhile joins the returning copy as device data, told in one message', async () => {
                setUpWithDialogs();
                await hiddenOwnersCopy();
                h.dispatch(remember('venus'));
                h.dispatch(accountActions.signInSucceeded({ account: ACCOUNT, returnUrl: null }));
                expect(await phrases(h)).toEqual(['mars', 'venus']);
                expect(notices).toEqual(['Added 1 phrase and 0 images to your account.']);
                const sent = h.api.pushes.flatMap(push => push.changes);
                expect(sent).toEqual(
                    expect.arrayContaining([
                        expect.objectContaining({ id: uuid(1) }),
                        expect.objectContaining({
                            op: 'phrase.put',
                            baseCursor: 7,
                            phrase: expect.objectContaining({ phrase: 'venus' }),
                        }),
                    ]),
                );
                expect(storage.loadMeta()).toMatchObject({ owner: ACCOUNT.id, cursor: 7, phase: 'ready' });
            });

            it('FR-018: a different account is warned of the hidden copy; continuing drops it and what was made meanwhile joins the new account', async () => {
                setUpWithDialogs();
                await hiddenOwnersCopy();
                h.dispatch(remember('venus'));
                h.run(() => syncEffects.otherAccount());
                answers.push(true);
                h.dispatch(signedIn(OTHER));
                expect(dialogs).toEqual([
                    expect.objectContaining({
                        message: expect.stringMatching(/its 1 change not sent yet will be lost/i),
                    }),
                ]);
                expect(h.emitted.slice(-2)).toEqual([
                    syncActions.deviceCopyRemoved({ reason: 'other-account' }),
                    syncActions.combineStarted(),
                ]);
                expect(storage.loadMeta()?.hidden).toBeUndefined();
                expect(storage.loadOutbox()).toEqual([]);
                expect(await phrases(h)).toEqual(['venus']);
            });

            describe('QA 2026-12-05 BUG 1: another account signed in on another page of the profile', () => {
                /** That page's answer: Continue lets the hidden copy and its changes go (FR-018). */
                function continuedElsewhere(): void {
                    TestBed.inject(SyncDeviceCopy).release();
                    window.dispatchEvent(
                        new StorageEvent('storage', { key: 'nasa-search.sync.v1', storageArea: localStorage }),
                    );
                }

                async function signedInElsewhere(): Promise<void> {
                    await hiddenOwnersCopy();
                    h.dispatch(remember('venus'));
                    vi.advanceTimersByTime(1_000);
                    h.run(() => syncEffects.otherAccount());
                    h.run(() => syncEffects.combine());
                    // This page leads and heard of the sign-in from the page where it happened.
                    h.dispatch(accountActions.sessionChangedElsewhere({ ended: null }), signedIn(OTHER));
                }

                it('the question is not asked here: the page where the account signed in asks it', async () => {
                    setUpWithDialogs();
                    await signedInElsewhere();
                    expect(dialogs).toEqual([]);
                    expect(h.api.pulls).toEqual([]);
                    expect(storage.loadMeta()?.hidden).toMatchObject({ owner: ACCOUNT.id });
                });

                it('FR-005, FR-017: continued there — this leading page combines what was made meanwhile into the new account, and says so', async () => {
                    setUpWithDialogs();
                    await signedInElsewhere();
                    continuedElsewhere();
                    expect(h.emitted).toContainEqual(syncActions.combineStarted());
                    expect(storedPhrases()).toEqual(['venus']);
                    expect(storage.loadMeta()).toMatchObject({ owner: OTHER.id, phase: 'ready' });
                    expect(storage.loadMeta()?.hidden).toBeUndefined();
                    const sent = h.api.pushes.flatMap(push => push.changes);
                    expect(sent).toEqual([
                        expect.objectContaining({
                            op: 'phrase.put',
                            phrase: expect.objectContaining({ phrase: 'venus' }),
                        }),
                    ]);
                    expect(notices).toEqual(['Added 1 phrase and 0 images to your account.']);
                });

                it('cancelled there — the session ends, the hidden copy stays and nothing is asked here', async () => {
                    setUpWithDialogs();
                    await signedInElsewhere();
                    h.dispatch(accountActions.sessionChangedElsewhere({ ended: null }), accountActions.signedOut());
                    continuedElsewhere();
                    expect(dialogs).toEqual([]);
                    expect(h.emitted).not.toContainEqual(syncActions.combineStarted());
                    expect(storedPhrases()).toEqual(['venus']);
                });

                it('QA 2026-12-05 re-test 2 BUG 1, FR-005, FR-018: a page that heard of the ended session from another page still asks when another account signs in on it', async () => {
                    setUpWithDialogs();
                    await hiddenOwnersCopy();
                    h.run(() => syncEffects.otherAccount());
                    // The leading page met the ended session and told this one, which checked it.
                    h.dispatch(
                        accountActions.sessionChangedElsewhere({ ended: null }),
                        accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }),
                    );
                    answers.push(true);
                    h.dispatch(accountActions.signInSucceeded({ account: OTHER, returnUrl: null }));
                    expect(dialogs).toEqual([
                        expect.objectContaining({ confirmLabel: 'Continue', cancelLabel: 'Cancel' }),
                    ]);
                    expect(h.emitted).toContainEqual(syncActions.otherAccountConfirmed());
                    expect(storage.loadMeta()?.hidden).toBeUndefined();
                });
            });

            it("FR-018: a different account's sign-out never removes the owner's copy; it stays hidden for its owner", async () => {
                setUpWithDialogs();
                storage.saveMeta(META);
                h.dispatch(remember('moon'));
                h.run(() => syncEffects.reconcile());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 0, held: 0 } }), signedIn(OTHER));
                h.dispatch(accountActions.signedOut());
                expect(await phrases(h)).toEqual([]);
                expect(storage.loadMeta()?.hidden).toMatchObject({ owner: ACCOUNT.id });
                expect(storage.loadMeta()?.hidden?.history).toContain('moon');
            });

            describe('a cold start (FR-017)', () => {
                const MARS_DOCUMENT = JSON.stringify({ version: 1, entries: [phraseRecord('mars')] });

                /** The profile as the owner's page left it, before this page starts. */
                function openWithOwnersCopy(): void {
                    localStorage.setItem('nasa-search.sync.v1', JSON.stringify(META));
                    localStorage.setItem('nasa-search.history.v1', MARS_DOCUMENT);
                    setUpWithDialogs();
                    h.run(() => syncEffects.reconcile());
                    h.run(() => syncEffects.start());
                }

                it('already signed out: the stored meta names the owner, so its copy is hidden before anything shows it', async () => {
                    openWithOwnersCopy();
                    expect(await phrases(h)).toEqual([]);
                    h.dispatch(accountActions.sessionAbsent({ reason: 'none' }));
                    expect(await phrases(h)).toEqual([]);
                    expect(storedHistory()).toBeNull();
                    expect(storage.loadMeta()?.hidden).toMatchObject({ owner: ACCOUNT.id, history: MARS_DOCUMENT });
                    expect((await h.state()).phase).toEqual({
                        status: 'failed',
                        reason: 'session-expired',
                        retryAt: null,
                    });
                });

                it('the owner signed in: the copy is shown once the session is known', async () => {
                    openWithOwnersCopy();
                    expect(await phrases(h)).toEqual([]);
                    h.dispatch(signedIn());
                    expect(await phrases(h)).toEqual(['mars']);
                });

                it('FR-015: the account service out of reach — the copy is shown and the device works offline', async () => {
                    openWithOwnersCopy();
                    h.dispatch(
                        accountActions.sessionCheckFailed({
                            error: { reason: 'unavailable', message: 'down', fieldIssues: [], retryAfterSeconds: null },
                        }),
                    );
                    expect(await phrases(h)).toEqual(['mars']);
                });

                it('a reload after the copy was hidden shows what was made meanwhile at once', async () => {
                    openWithOwnersCopy();
                    h.dispatch(accountActions.sessionAbsent({ reason: 'none' }));
                    h.dispatch(remember('venus'));
                    vi.advanceTimersByTime(1_000);
                    TestBed.resetTestingModule();
                    setUpWithDialogs();
                    h.run(() => syncEffects.start());
                    expect(await phrases(h)).toEqual(['venus']);
                    expect((await h.state()).phase).toMatchObject({ status: 'failed', reason: 'session-expired' });
                });
            });
        });

        describe('otherAccount', () => {
            it("FR-018: continuing drops the other account's copy and takes the signed-in account's", async () => {
                setUpWithDialogs();
                storage.putEntry(phrasePut(1, 'moon'));
                h.dispatch(remember('moon'), syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }));
                h.dispatch(signedIn(OTHER));
                h.run(() => syncEffects.otherAccount());
                h.dispatch(syncActions.otherAccountConfirmed());
                expect(h.emitted.slice(-2)).toEqual([
                    syncActions.deviceCopyRemoved({ reason: 'other-account' }),
                    syncActions.ownerAdopted({ accountId: OTHER.id }),
                ]);
                expect(storage.loadOutbox()).toEqual([]);
                expect(await phrases(h)).toEqual([]);
            });

            it('QA 2026-12-05 BUG 1: continuing after another page already let the copy go removes nothing — what the device holds joins the account', () => {
                setUpWithDialogs();
                h.dispatch(remember('venus'));
                vi.advanceTimersByTime(1_000);
                h.dispatch(syncActions.started({ meta: null, outbox: { pending: 0, held: 0 } }), signedIn(OTHER));
                h.run(() => syncEffects.otherAccount());
                h.dispatch(syncActions.otherAccountConfirmed());
                expect(h.emitted).toEqual([syncActions.combineStarted()]);
                expect(storedPhrases()).toEqual(['venus']);
            });

            it('FR-018: cancelling signs the new session out; the copy stays', () => {
                setUpWithDialogs();
                h.run(() => syncEffects.otherAccount());
                h.dispatch(syncActions.otherAccountCancelled());
                expect(h.emitted).toEqual([accountActions.signOutRequested()]);
            });
        });

        describe('combine', () => {
            const accountMoon: SyncRecord = {
                seq: 3,
                kind: 'phrase',
                key: 'moon',
                removed: false,
                phrase: { ...phraseRecord('moon', 2), lastUsedAt: T0 - 50_000 },
            };
            const accountMars: SyncRecord = {
                seq: 5,
                kind: 'phrase',
                key: 'mars',
                removed: false,
                phrase: phraseRecord('mars'),
            };

            function startCombine(): void {
                h.run(() => syncEffects.combine());
                h.dispatch(signedIn(), syncActions.combineStarted());
            }

            it('FR-005, FR-006: the whole account and the device copy become one copy, the same on both sides', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'), remember('venus'));
                h.api.answerPull = since => of(since === 0 ? page([accountMoon], 3, true) : page([accountMars], 5));
                startCombine();
                expect(h.api.pulls.map(pull => pull.since)).toEqual([0, 3]);
                expect(await phrases(h)).toEqual(['mars', 'moon', 'venus']);
                const moon = (await firstValueFrom(h.store.select(selectAllEntries))).find(e => e.phrase === 'moon');
                expect(moon?.useCount).toBe(3);
                const queued = storage.loadOutbox().map(entry => entry.change);
                expect(queued.map(change => change.op).sort()).toEqual(['phrase.put', 'phrase.put']);
                expect(queued.every(change => change.baseCursor === 5)).toBe(true);
                expect(storage.loadMeta()).toMatchObject({ owner: ACCOUNT.id, cursor: 5, phase: 'ready' });
                expect(await h.state()).toMatchObject({ owner: ACCOUNT.id, cursor: 5, pending: 2 });
                expect(h.emitted.at(-1)).toEqual(
                    syncActions.combineFinished({
                        summary: { phrasesAdded: 1, imagesAdded: 0, trimmed: [] },
                        owner: ACCOUNT.id,
                        cursor: 5,
                        outbox: { pending: 2, held: 0 },
                    }),
                );
            });

            it('FR-012 (decision T423): a combined change carries the time of the use it stands for, not the sign-in', () => {
                setUpWithDialogs();
                h.dispatch(remember('venus'));
                vi.advanceTimersByTime(60_000);
                startCombine();
                const [venus] = storage.loadOutbox();
                expect(venus?.change.madeAt).toBe(T0);
            });

            it('FR-005: a reload in the middle repeats the copy, never the summing', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                h.api.answerPull = () => of(page([accountMoon], 3));
                // The combine is staged, then the page goes away before anything else is written.
                const stage = vi.spyOn(SyncDeviceCopy.prototype, 'finishCombine').mockImplementationOnce(() => {
                    throw new Error('the page went away');
                });
                startCombine();
                stage.mockRestore();
                expect(storage.loadMeta()).toMatchObject({ phase: 'combining', staged: { accountId: ACCOUNT.id } });

                TestBed.resetTestingModule();
                setUpWithDialogs();
                h.run(() => syncEffects.start());
                const moon = (await firstValueFrom(h.store.select(selectAllEntries))).find(e => e.phrase === 'moon');
                expect(moon?.useCount).toBe(3);
                expect(h.api.pulls).toEqual([]);
                expect(storage.loadMeta()).toMatchObject({ owner: ACCOUNT.id, phase: 'ready' });
                expect(storage.loadMeta()?.staged).toBeUndefined();
            });

            it('Edge Cases (large first sync): a copy the browser cannot hold is refused; the device copy stays untouched', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                vi.spyOn(SyncStorage.prototype, 'stage').mockReturnValue(false);
                startCombine();
                expect(h.emitted.at(-1)).toEqual(
                    syncActions.combineFailed({ error: { kind: 'failed', reason: 'storage-full' } }),
                );
                expect(await phrases(h)).toEqual(['moon']);
                expect((await h.state()).owner).toBeNull();
            });

            it('FR-020 (web review, 2026-12-04): a combined copy the browser refuses to write out says storage is full', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                vi.spyOn(SyncStorage.prototype, 'putEntry').mockReturnValue(false);
                startCombine();
                expect(h.emitted.slice(-2)).toEqual([
                    expect.objectContaining({ type: syncActions.combineFinished.type }),
                    syncActions.storageRefused(),
                ]);
                expect((await h.state()).phase).toEqual({ status: 'failed', reason: 'storage-full', retryAt: null });
            });

            it('FR-019: only the leading tab combines; the others follow its meta', () => {
                setUpWithDialogs();
                h.leader.next(false);
                h.dispatch(remember('moon'));
                startCombine();
                expect(h.api.pulls).toEqual([]);
            });

            it('FR-016: an account that cannot be reached fails the combine — the copy stays — and it is tried again', async () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                h.api.answerPull = () => throwError(() => createAppError('network.unavailable'));
                startCombine();
                expect(h.emitted.at(-1)).toEqual(
                    syncActions.combineFailed({ error: { kind: 'failed', reason: 'unavailable' } }),
                );
                expect(await phrases(h)).toEqual(['moon']);
                expect((await h.state()).owner).toBeNull();
                h.api.answerPull = () => of(page([], 0));
                vi.advanceTimersByTime(5_000);
                expect(h.api.pulls).toHaveLength(2);
                expect((await h.state()).owner).toBe(ACCOUNT.id);
            });

            it('FR-016 (re-review 2026-12-05): failed combines wait 5, 10, 20, 40, 80, 160 s, then 5 min — one step per retry', () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                h.api.answerPull = () => throwError(() => createAppError('network.unavailable'));
                startCombine();
                for (const seconds of [5, 10, 20, 40, 80, 160, 300, 300]) {
                    const pulls = h.api.pulls.length;
                    vi.advanceTimersByTime(seconds * 1_000 - 1);
                    expect(h.api.pulls, `still waiting ${seconds} s`).toHaveLength(pulls);
                    vi.advanceTimersByTime(1);
                    expect(h.api.pulls, `tried again after ${seconds} s`).toHaveLength(pulls + 1);
                }
            });

            it('a session that changes meanwhile stops the combine and its retries', () => {
                setUpWithDialogs();
                h.dispatch(remember('moon'));
                h.api.answerPull = () => throwError(() => createAppError('network.unavailable'));
                startCombine();
                h.dispatch(accountActions.signedOut());
                vi.advanceTimersByTime(60_000);
                expect(h.api.pulls).toHaveLength(1);
            });
        });

        describe('signOutCheck', () => {
            function check(): Promise<boolean> {
                return firstValueFrom(TestBed.inject(SignOutChecks).confirm());
            }

            it('FR-022: with changes waiting, the user is warned; waiting — the default — keeps the session and sends them', async () => {
                setUpWithDialogs();
                const seen: Action[] = [];
                TestBed.inject<Actions>(Actions).subscribe(action => seen.push(action));
                h.watch(() => syncEffects.signOutCheck());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 1, held: 0 } }), signedIn());
                answers.push(false);
                expect(await check()).toBe(false);
                expect(dialogs[0]).toMatchObject({
                    message: '1 change has not reached your account yet. Signing out now loses them.',
                    cancelLabel: 'Wait for them',
                    confirmLabel: 'Sign out anyway',
                });
                expect(seen).toContainEqual(syncActions.syncRequested());
            });

            it('FR-022: the user may sign out anyway', async () => {
                setUpWithDialogs();
                h.watch(() => syncEffects.signOutCheck());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 2, held: 1 } }), signedIn());
                answers.push(true);
                expect(await check()).toBe(true);
            });

            it("QA 2026-12-06 BUG 1 (PWA FR-024): after a start that could not reach the account, the owner's waiting changes are warned about first", async () => {
                setUpWithDialogs();
                h.watch(() => syncEffects.signOutCheck());
                h.dispatch(
                    syncActions.started({ meta: META, outbox: { pending: 3, held: 0 } }),
                    accountActions.sessionCheckFailed({
                        error: { reason: 'unavailable', message: 'x', fieldIssues: [], retryAfterSeconds: null },
                    }),
                );
                answers.push(false);
                expect(await check()).toBe(false);
                expect(dialogs[0]).toMatchObject({
                    message: '3 changes have not reached your account yet. Signing out now loses them.',
                });
            });

            it('FR-022: with nothing waiting, sign-out asks nothing', async () => {
                setUpWithDialogs();
                h.watch(() => syncEffects.signOutCheck());
                h.dispatch(syncActions.started({ meta: META, outbox: { pending: 0, held: 0 } }), signedIn());
                expect(await check()).toBe(true);
                expect(dialogs).toEqual([]);
            });
        });

        describe('notify', () => {
            it('FR-007: one message says what the first sign-in added and names every trimmed image', () => {
                setUpWithDialogs();
                h.watch(() => syncEffects.notify());
                h.dispatch(
                    syncActions.combineFinished({
                        summary: {
                            phrasesAdded: 12,
                            imagesAdded: 1,
                            trimmed: [{ imageId: 'PIA1', title: 'Gale crater' }],
                        },
                        owner: ACCOUNT.id,
                        cursor: 5,
                        outbox: { pending: 0, held: 0 },
                    }),
                );
                expect(notices).toEqual([
                    'Added 12 phrases and 1 image to your account. Kept the 20 most recently changed polygons on: Gale crater.',
                ]);
            });

            it('QA 2026-12-05 re-test 2 BUG 2, FR-015: changes the account refused are told, with how many', () => {
                setUpWithDialogs();
                h.watch(() => syncEffects.notify());
                h.dispatch(
                    syncActions.changesRefused({ count: 1, outbox: { pending: 0, held: 0 } }),
                    syncActions.changesRefused({ count: 3, outbox: { pending: 0, held: 0 } }),
                );
                expect(notices).toEqual([
                    'Your account refused 1 change; it stays only on this device.',
                    'Your account refused 3 changes; they stay only on this device.',
                ]);
            });

            it('«Open questions» 2: the device whose push trimmed an image names it', () => {
                setUpWithDialogs();
                h.watch(() => syncEffects.notify());
                h.dispatch(
                    syncActions.pushSucceeded({
                        results: [],
                        trimmed: [{ imageId: 'PIA1', title: 'Gale crater' }, { imageId: 'PIA2' }],
                        quota: QUOTA,
                        at: T0,
                        outbox: { pending: 0, held: 0 },
                    }),
                );
                expect(notices).toEqual(['Kept the 20 most recently changed polygons on: Gale crater, PIA2.']);
            });

            it('FR-007 (verify 2026-12-05: said twice): a page in front says what another page combined once, whatever the leader writes after', async () => {
                setUpWithDialogs();
                storage.saveMeta(META);
                h.watch(() => syncEffects.notify());
                storage.saveCombinedNotice({ phrasesAdded: 1, imagesAdded: 0, trimmed: [] });
                // Another page combined: its notice key changes under this page.
                window.dispatchEvent(
                    new StorageEvent('storage', {
                        key: 'nasa-search.sync.v1.combined-notice',
                        storageArea: localStorage,
                    }),
                );
                await Promise.resolve();
                storage.saveMeta({ ...META, cursor: 9 });
                h.dispatch(syncActions.metaChangedElsewhere({ meta: storage.loadMeta() }));
                h.pageReturn.next();
                await Promise.resolve();
                expect(notices).toEqual(['Added 1 phrase and 0 images to your account.']);
            });

            describe('owner 2026-12-05 ("Yes, to the visible tab"): push notices are said where the user is', () => {
                const REFUSED = 'Your account refused 2 changes; they stay only on this device.';
                const TRIMMED = 'Kept the 20 most recently changed polygons on: Gale crater.';
                const refused = (): Action => syncActions.changesRefused({ count: 2, outbox: { pending: 0, held: 0 } });
                const trimmed = (): Action =>
                    syncActions.pushSucceeded({
                        results: [],
                        trimmed: [{ imageId: 'PIA1', title: 'Gale crater' }],
                        quota: QUOTA,
                        at: T0,
                        outbox: { pending: 0, held: 0 },
                    });

                it('FR-015, FR-020: a leading page in the background says nothing; it leaves the notices for the page in front', () => {
                    setUpWithDialogs();
                    isVisible = false;
                    h.watch(() => syncEffects.notify());
                    h.dispatch(refused(), trimmed());
                    expect(notices).toEqual([]);
                    expect(storage.takeNotices().map(notice => notice.kind)).toEqual(['refused', 'trimmed']);
                });

                it('FR-015, FR-020: the page in front says what another page left, once — on hearing it, or on coming back', async () => {
                    setUpWithDialogs();
                    h.watch(() => syncEffects.notify());
                    storage.saveNotice({ id: uuid(1), at: T0, kind: 'refused', count: 2 });
                    window.dispatchEvent(
                        new StorageEvent('storage', {
                            key: `nasa-search.sync.v1.notice.${uuid(1)}`,
                            storageArea: localStorage,
                        }),
                    );
                    storage.saveNotice({ id: uuid(2), at: T0 + 1, kind: 'trimmed', titles: ['Gale crater'] });
                    h.pageReturn.next();
                    h.pageReturn.next();
                    await Promise.resolve();
                    expect(notices).toEqual([REFUSED, TRIMMED]);
                    expect(storage.takeNotices()).toEqual([]);
                });

                it('review 2026-12-05: a notice the browser refuses to store for the other pages is logged with what it was', () => {
                    setUpWithDialogs();
                    isVisible = false;
                    vi.spyOn(storage, 'saveNotice').mockReturnValue(false);
                    h.watch(() => syncEffects.notify());
                    h.dispatch(refused(), trimmed());
                    expect(h.logger.warn).toHaveBeenCalledWith(
                        'A sync notice could not be stored for the page in front; only this page can say it',
                        { kind: 'refused', count: 2 },
                    );
                    expect(h.logger.warn).toHaveBeenCalledWith(
                        'A sync notice could not be stored for the page in front; only this page can say it',
                        { kind: 'trimmed', images: 1 },
                    );
                });

                it('FR-015, FR-020: a leading page in front says its own notices at once, and only once', () => {
                    setUpWithDialogs();
                    h.watch(() => syncEffects.notify());
                    h.dispatch(refused(), trimmed());
                    h.pageReturn.next();
                    expect(notices).toEqual([REFUSED, TRIMMED]);
                    expect(storage.takeNotices()).toEqual([]);
                });
            });

            describe('QA 2026-12-04 BUG 3: the quota notice', () => {
                const OVER_QUOTA =
                    'An image did not fit in your account (500 images); its polygons wait on this device.';
                const held = (count: number): Action =>
                    syncActions.outboxChanged({ outbox: { pending: count, held: count } });

                /** The snack bar opens after a lazy import: let its promise settle. */
                async function settled(): Promise<void> {
                    await Promise.resolve();
                    await Promise.resolve();
                }

                function setUpQuota(): void {
                    setUpWithDialogs();
                    storage.saveMeta(META);
                    own(h);
                    h.watch(() => syncEffects.notify());
                }

                it('FR-027: the first image that does not fit is told once, through the sync notices, and marked shown then', async () => {
                    setUpQuota();
                    h.dispatch(held(1));
                    await settled();
                    expect(notices).toEqual([OVER_QUOTA]);
                    expect(storage.loadMeta()?.quotaNoticeShown).toBe(true);

                    h.dispatch(held(2), held(1));
                    h.pageReturn.next();
                    await settled();
                    expect(notices).toEqual([OVER_QUOTA]);
                });

                it('FR-027, FR-019: a page in the background leaves the notice to the page the user is on, or to its own return', async () => {
                    setUpQuota();
                    isVisible = false;
                    h.dispatch(held(1));
                    await settled();
                    expect(notices).toEqual([]);
                    expect(storage.loadMeta()?.quotaNoticeShown).toBe(false);

                    isVisible = true;
                    h.pageReturn.next();
                    await settled();
                    expect(notices).toEqual([OVER_QUOTA]);
                    expect(storage.loadMeta()?.quotaNoticeShown).toBe(true);
                });

                it('FR-027: a notice that could not be shown is not marked shown, so it is told at the next chance', async () => {
                    setUpQuota();
                    isNoticeShown = false;
                    h.dispatch(held(1));
                    await settled();
                    expect(storage.loadMeta()?.quotaNoticeShown).toBe(false);

                    isNoticeShown = true;
                    h.pageReturn.next();
                    await settled();
                    expect(notices).toEqual([OVER_QUOTA, OVER_QUOTA]);
                    expect(storage.loadMeta()?.quotaNoticeShown).toBe(true);
                });

                it('FR-027: told again only after the quota frees', async () => {
                    setUpQuota();
                    h.dispatch(held(1));
                    await settled();
                    h.dispatch(
                        syncActions.pageReceived({ records: [], cursor: 7, hasMore: false, quota: QUOTA, at: T0 }),
                    );
                    expect(storage.loadMeta()?.quotaNoticeShown).toBe(false);
                    h.dispatch(held(0), held(1));
                    await settled();
                    expect(notices).toEqual([OVER_QUOTA, OVER_QUOTA]);
                });

                it("FR-027: a device whose copy is not the signed-in account's says nothing", async () => {
                    setUpWithDialogs();
                    storage.saveMeta(META);
                    h.watch(() => syncEffects.notify());
                    h.dispatch(held(1));
                    await settled();
                    expect(notices).toEqual([]);
                });
            });
        });
    });
});
