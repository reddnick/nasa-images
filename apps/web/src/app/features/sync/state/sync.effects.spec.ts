import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DestroyRef, EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Actions } from '@ngrx/effects';
import { Action, provideState, provideStore, Store } from '@ngrx/store';
import { BehaviorSubject, firstValueFrom, Observable, of, Subject, Subscription, throwError } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { DEFAULT_SYNC_CONFIG, SYNC_CONFIG, SyncConfig } from '../../../core/config/sync-config.token';
import { createAppError } from '../../../core/error/app-error';
import { NETWORK_ONLINE } from '../../../core/lifecycle/online.token';
import { PAGE_RETURN } from '../../../core/lifecycle/page-return.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { Account, accountActions, ACCOUNT_PROVIDERS } from '../../account';
import { annotationsActions, ANNOTATIONS_PROVIDERS } from '../../annotations';
import { HISTORY_PROVIDERS, historyActions, selectAllEntries } from '../../search';
import { outboxCount } from '../data/outbox';
import { SyncLeader } from '../data/sync-leader';
import { SyncStorage } from '../data/sync-storage';
import { SyncApi } from '../data/sync.api';
import { OutboxEntry, SyncMeta } from '../data/sync.models';
import { PhraseRecord, PullResult, PushResult, SyncRecord, WireChange } from '../data/sync.schemas';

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
    const pageReturn = new Subject<void>();
    const online = new BehaviorSubject(true);
    const logger = { warn: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
        providers: [
            provideStore(),
            provideHttpClient(),
            provideHttpClientTesting(),
            ACCOUNT_PROVIDERS,
            HISTORY_PROVIDERS,
            ANNOTATIONS_PROVIDERS,
            provideState(syncFeature),
            { provide: SyncApi, useValue: api },
            { provide: SyncLeader, useValue: { isLeader$: leader.asObservable() } },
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
                historyActions.remoteApplied.type,
                syncActions.inboxApplied.type,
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

    describe('retry', () => {
        it('FR-016: a failure is tried again when its wait is over; a success or a reconnection cancels the wait', () => {
            const scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
            scheduler.run(({ hot, expectObservable }) => {
                const failedUntil = (retryAt: number): Action =>
                    syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt });
                const actions$ = hot('a 9ms b 2ms s 9ms c', {
                    a: failedUntil(5),
                    b: failedUntil(30),
                    s: syncActions.pageReceived({ records: [], cursor: 1, hasMore: false, quota: QUOTA, at: 0 }),
                    c: failedUntil(25),
                });
                const effect$ = TestBed.runInInjectionContext(() =>
                    syncEffects.retry(new Actions(actions$), () => scheduler.now()),
                );
                expectObservable(effect$).toBe('----- r 19ms r', { r: syncActions.syncRequested() });
            });
        });

        it('FR-016: a failure that needs the user is not retried', () => {
            const scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('f', {
                    f: syncActions.pullFailed({ error: { kind: 'failed', reason: 'unreadable' }, retryAt: null }),
                });
                expectObservable(syncEffects.retry(new Actions(actions$), () => scheduler.now())).toBe('');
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
});
