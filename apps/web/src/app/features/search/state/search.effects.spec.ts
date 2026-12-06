import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { Action, Store } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { DEFAULT_OFFLINE_CONFIG } from '../../../core/config/offline-config.token';
import { DEFAULT_SEARCH_CONFIG, SearchConfig } from '../../../core/config/search-config.token';
import { createAppError } from '../../../core/error/app-error';
import { AppLogger } from '../../../core/logging/app-logger';
import { OfflineImages } from '../../../core/offline/offline-images';
import { NasaImagesApi } from '../data/nasa-images.api';
import { SavedResults } from '../data/saved-results';
import { SearchBatch, SearchResult } from '../data/search.models';

import { selectHistoryHydrated, selectStoredEntries } from './history.selectors';
import { searchActions } from './search.actions';
import { searchEffects } from './search.effects';
import { selectLoadRequest, selectPhrase, selectResults } from './search.selectors';

const CONFIG: SearchConfig = { ...DEFAULT_SEARCH_CONFIG, pauseMs: 300, minLength: 2, maxLength: 100 };

const batch = (phrase: string, page: number, total: number): SearchBatch => ({ phrase, page, total, results: [] });

const ONLINE = (): boolean => true;
const OFFLINE = (): boolean => false;
const NOTHING_SAVED = { read: vi.fn(), save: vi.fn(), keepOnly: vi.fn() } as unknown as SavedResults;

describe('search effects', () => {
    let scheduler: TestScheduler;

    beforeEach(() => {
        scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
    });

    describe('typeahead', () => {
        const input = (raw: string, immediate = false): Action => searchActions.inputChanged({ raw, immediate });

        it('FR-001, FR-003: a burst of keystrokes becomes one search once the user pauses for 300 ms', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a 50ms b 50ms c 50ms d', {
                    a: input('m'),
                    b: input('mo'),
                    c: input('moo'),
                    d: input('moon'),
                });
                expectObservable(searchEffects.typeahead(actions$, CONFIG)).toBe('453ms r', {
                    r: searchActions.searchRequested({ phrase: 'moon' }),
                });
            });
        });

        it('FR-002, FR-006: spellings that normalise to the same phrase do not search twice', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a 400ms b 400ms c', { a: input('Moon'), b: input(' moon '), c: input('MOON') });
                expectObservable(searchEffects.typeahead(actions$, CONFIG)).toBe('300ms r', {
                    r: searchActions.searchRequested({ phrase: 'moon' }),
                });
            });
        });

        it('FR-004: a phrase below the minimum length is reported too short, never searched', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a', { a: input('m') });
                expectObservable(searchEffects.typeahead(actions$, CONFIG)).toBe('300ms t', {
                    t: searchActions.inputTooShort({ phrase: 'm' }),
                });
            });
        });

        it('FR-004 (changed 2026-12-03): only letters and digits count toward the minimum — "a!" and "?x" never search, "3d" does', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a 400ms b 400ms c', { a: input('a!'), b: input('?x'), c: input('3d') });
                expectObservable(searchEffects.typeahead(actions$, CONFIG)).toBe('300ms s 400ms t 400ms r', {
                    s: searchActions.inputTooShort({ phrase: 'a!' }),
                    t: searchActions.inputTooShort({ phrase: '?x' }),
                    r: searchActions.searchRequested({ phrase: '3d' }),
                });
            });
        });

        it('FR-006: clearing the field (or typing only spaces) clears the search', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a 400ms b', { a: input('moon'), b: input('   ') });
                expectObservable(searchEffects.typeahead(actions$, CONFIG)).toBe('300ms r 100ms c', {
                    r: searchActions.searchRequested({ phrase: 'moon' }),
                    c: searchActions.inputCleared(),
                });
            });
        });

        it('FR-014 (history): an immediate input skips the pause', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a', { a: input('mars rover', true) });
                expectObservable(searchEffects.typeahead(actions$, CONFIG)).toBe('r', {
                    r: searchActions.searchRequested({ phrase: 'mars rover' }),
                });
            });
        });

        it('FR-004: the phrase is cut at the maximum length before anything else', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a', { a: input('x'.repeat(150), true) });
                expectObservable(searchEffects.typeahead(actions$, { ...CONFIG, maxLength: 10 })).toBe('r', {
                    r: searchActions.searchRequested({ phrase: 'x'.repeat(10) }),
                });
            });
        });
    });

    describe('loadFirstPage', () => {
        it('FR-008: a requested search fetches page 1 and emits the batch', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = {
                    search: vi.fn(() => cold('--b|', { b: { batch: batch('moon', 1, 10), fetchedAt: 0 } })),
                } as unknown as NasaImagesApi;
                const actions$ = hot('r', { r: searchActions.searchRequested({ phrase: 'moon' }) });
                expectObservable(searchEffects.loadFirstPage(actions$, api, ONLINE, NOTHING_SAVED)).toBe('--l', {
                    l: searchActions.batchLoaded({ batch: batch('moon', 1, 10), fetchedAt: 0 }),
                });
                scheduler.flush();
                expect(api.search).toHaveBeenCalledWith('moon', 1);
            });
        });

        it('FR-005: a newer phrase abandons the request of the older one', () => {
            scheduler.run(({ hot, cold, expectObservable, expectSubscriptions }) => {
                const moon = cold('----b|', { b: { batch: batch('moon', 1, 10), fetchedAt: 0 } });
                const mars = cold('--b|', { b: { batch: batch('mars', 1, 5), fetchedAt: 0 } });
                const api = {
                    search: vi.fn((phrase: string) => (phrase === 'moon' ? moon : mars)),
                } as unknown as NasaImagesApi;
                const actions$ = hot('a-b', {
                    a: searchActions.searchRequested({ phrase: 'moon' }),
                    b: searchActions.searchRequested({ phrase: 'mars' }),
                });
                expectObservable(searchEffects.loadFirstPage(actions$, api, ONLINE, NOTHING_SAVED)).toBe('----l', {
                    l: searchActions.batchLoaded({ batch: batch('mars', 1, 5), fetchedAt: 0 }),
                });
                expectSubscriptions(moon.subscriptions).toBe('^-!');
            });
        });

        it('FR-006: clearing the field abandons the page-1 request in flight', () => {
            scheduler.run(({ hot, cold, expectObservable, expectSubscriptions }) => {
                const moon = cold('----b|', { b: { batch: batch('moon', 1, 10), fetchedAt: 0 } });
                const api = { search: vi.fn(() => moon) } as unknown as NasaImagesApi;
                const actions$ = hot('a-c', {
                    a: searchActions.searchRequested({ phrase: 'moon' }),
                    c: searchActions.inputCleared(),
                });
                expectObservable(searchEffects.loadFirstPage(actions$, api, ONLINE, NOTHING_SAVED)).toBe('');
                expectSubscriptions(moon.subscriptions).toBe('^-!');
            });
        });

        it('FR-005: shortening the phrase below the minimum abandons the page-1 request in flight (QA re-test)', () => {
            scheduler.run(({ hot, cold, expectObservable, expectSubscriptions }) => {
                const moon = cold('----b|', { b: { batch: batch('oberon', 1, 5), fetchedAt: 0 } });
                const api = { search: vi.fn(() => moon) } as unknown as NasaImagesApi;
                const actions$ = hot('a-t', {
                    a: searchActions.searchRequested({ phrase: 'oberon' }),
                    t: searchActions.inputTooShort({ phrase: 'o' }),
                });
                expectObservable(searchEffects.loadFirstPage(actions$, api, ONLINE, NOTHING_SAVED)).toBe('');
                expectSubscriptions(moon.subscriptions).toBe('^-!');
            });
        });

        it('FR-018: a failure becomes batchFailed for that phrase and page, without the cause', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const error = createAppError('network.unavailable', { status: 503, cause: new Error('raw') });
                const api = { search: vi.fn(() => throwError(() => error)) } as unknown as NasaImagesApi;
                const actions$ = hot('r', { r: searchActions.searchRequested({ phrase: 'moon' }) });
                expectObservable(searchEffects.loadFirstPage(actions$, api, ONLINE, NOTHING_SAVED)).toBe('f', {
                    f: searchActions.batchFailed({
                        phrase: 'moon',
                        page: 1,
                        error: { code: 'network.unavailable', message: error.message, status: 503, retryable: true },
                    }),
                });
            });
        });

        it('FR-018: a non-AppError failure is reported as unknown', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const api = { search: vi.fn(() => throwError(() => new Error('boom'))) } as unknown as NasaImagesApi;
                const actions$ = hot('r', { r: searchActions.searchRequested({ phrase: 'moon' }) });
                expectObservable(searchEffects.loadFirstPage(actions$, api, ONLINE, NOTHING_SAVED)).toBe('f', {
                    f: searchActions.batchFailed({
                        phrase: 'moon',
                        page: 1,
                        error: expect.objectContaining({ code: 'unknown', retryable: false }) as never,
                    }),
                });
            });
        });
    });

    describe('loadNextPage', () => {
        let store: MockStore;

        beforeEach(() => {
            TestBed.configureTestingModule({ providers: [provideMockStore()] });
            store = TestBed.inject(MockStore);
        });

        // overrideSelector changes the global selector for good; other spec files share it (test isolation).
        afterEach(() => store.resetSelectors());

        it('FR-009: load more fetches the next page of the current phrase while the tail is loading', () => {
            store.overrideSelector(selectLoadRequest, { phrase: 'moon', nextPage: 3, tail: 'loading' });
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = {
                    search: vi.fn(() => cold('-b|', { b: { batch: batch('moon', 3, 500), fetchedAt: 0 } })),
                } as unknown as NasaImagesApi;
                const actions$ = hot('m', { m: searchActions.loadMore() });
                expectObservable(searchEffects.loadNextPage(actions$, store as Store, api, () => true)).toBe('-l', {
                    l: searchActions.batchLoaded({ batch: batch('moon', 3, 500), fetchedAt: 0 }),
                });
                scheduler.flush();
                expect(api.search).toHaveBeenCalledWith('moon', 3);
            });
        });

        it('QA 2026-12-06 BUG 7 (PWA FR-009): offline, the next batch is not requested — it needs the connection', () => {
            store.overrideSelector(selectLoadRequest, { phrase: 'moon', nextPage: 2, tail: 'loading' });
            scheduler.run(({ hot, expectObservable }) => {
                const api = { search: vi.fn() } as unknown as NasaImagesApi;
                const actions$ = hot('m', { m: searchActions.loadMore() });
                expectObservable(searchEffects.loadNextPage(actions$, store as Store, api, () => false)).toBe('n', {
                    n: searchActions.nextBatchNeedsConnection({ phrase: 'moon' }),
                });
                scheduler.flush();
                expect(api.search).not.toHaveBeenCalled();
            });
        });

        it('FR-009: nothing is fetched when the reducer did not accept the load (tail not loading)', () => {
            store.overrideSelector(selectLoadRequest, { phrase: 'moon', nextPage: 3, tail: 'end' });
            scheduler.run(({ hot, expectObservable }) => {
                const api = { search: vi.fn() } as unknown as NasaImagesApi;
                const actions$ = hot('m', { m: searchActions.loadMore() });
                expectObservable(searchEffects.loadNextPage(actions$, store as Store, api, () => true)).toBe('');
                scheduler.flush();
                expect(api.search).not.toHaveBeenCalled();
            });
        });

        it('FR-009: a second load more while one page is in flight does not start another request', () => {
            store.overrideSelector(selectLoadRequest, { phrase: 'moon', nextPage: 2, tail: 'loading' });
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = {
                    search: vi.fn(() => cold('----b|', { b: { batch: batch('moon', 2, 500), fetchedAt: 0 } })),
                } as unknown as NasaImagesApi;
                const actions$ = hot('m-m', { m: searchActions.loadMore() });
                expectObservable(searchEffects.loadNextPage(actions$, store as Store, api, () => true)).toBe('----l', {
                    l: searchActions.batchLoaded({ batch: batch('moon', 2, 500), fetchedAt: 0 }),
                });
                scheduler.flush();
                expect(api.search).toHaveBeenCalledTimes(1);
            });
        });

        it('FR-005: a new search abandons the page still loading for the old phrase', () => {
            store.overrideSelector(selectLoadRequest, { phrase: 'moon', nextPage: 2, tail: 'loading' });
            scheduler.run(({ hot, cold, expectObservable, expectSubscriptions }) => {
                const page = cold('----b|', { b: { batch: batch('moon', 2, 500), fetchedAt: 0 } });
                const api = { search: vi.fn(() => page) } as unknown as NasaImagesApi;
                const actions$ = hot('m-s', {
                    m: searchActions.loadMore(),
                    s: searchActions.searchRequested({ phrase: 'mars' }),
                });
                expectObservable(searchEffects.loadNextPage(actions$, store as Store, api, () => true)).toBe('');
                expectSubscriptions(page.subscriptions).toBe('^-!');
            });
        });

        it('FR-019: retrying the tail fetches the same next page; a failure lands in the tail', () => {
            store.overrideSelector(selectLoadRequest, { phrase: 'moon', nextPage: 4, tail: 'loading' });
            scheduler.run(({ hot, expectObservable }) => {
                const error = createAppError('network.offline', { status: 0 });
                const api = { search: vi.fn(() => throwError(() => error)) } as unknown as NasaImagesApi;
                const actions$ = hot('r', { r: searchActions.retryTail() });
                expectObservable(searchEffects.loadNextPage(actions$, store as Store, api, () => true)).toBe('f', {
                    f: searchActions.batchFailed({ phrase: 'moon', page: 4, error }),
                });
            });
        });
    });

    describe('retry', () => {
        let store: MockStore;
        // overrideSelector changes the global selector for good; other spec files share it (test isolation).
        afterEach(() => store.resetSelectors());

        it('FR-019: try again re-requests the current phrase, and does nothing without one', () => {
            TestBed.configureTestingModule({ providers: [provideMockStore()] });
            store = TestBed.inject(MockStore);
            store.overrideSelector(selectPhrase, 'moon');
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('r', { r: searchActions.retry() });
                expectObservable(searchEffects.retry(actions$, store as Store)).toBe('s', {
                    s: searchActions.searchRequested({ phrase: 'moon' }),
                });
            });
            store.overrideSelector(selectPhrase, '');
            store.refreshState();
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('r', { r: searchActions.retry() });
                expectObservable(searchEffects.retry(actions$, store as Store)).toBe('');
            });
            // overrideSelector changes the global selector for good; other spec files share it.
            store.resetSelectors();
        });
    });

    describe('report', () => {
        it('FR-007: the first page of a search reports success with the total, or emptiness', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('a-b-c', {
                    a: searchActions.batchLoaded({ batch: batch('moon', 1, 10), fetchedAt: 0 }),
                    b: searchActions.batchLoaded({ batch: batch('xqzv', 1, 0), fetchedAt: 0 }),
                    c: searchActions.batchLoaded({ batch: batch('moon', 2, 10), fetchedAt: 0 }),
                });
                const now = (): number => 1_700_000_000_000;
                expectObservable(searchEffects.report(actions$, now)).toBe('s-e', {
                    s: searchActions.searchSucceeded({ phrase: 'moon', total: 10, at: 1_700_000_000_000 }),
                    e: searchActions.searchEmpty({ phrase: 'xqzv', at: 1_700_000_000_000 }),
                });
            });
        });
    });

    describe('announce', () => {
        let store: MockStore;
        const announcer = (): LiveAnnouncer =>
            ({ announce: vi.fn(() => Promise.resolve()) }) as unknown as LiveAnnouncer;
        const logger = (): AppLogger => ({ warn: vi.fn(), error: vi.fn() });
        const spokenBy = (a: LiveAnnouncer): string[] =>
            (a.announce as ReturnType<typeof vi.fn>).mock.calls.map(call => String(call[0]));

        beforeEach(() => {
            TestBed.configureTestingModule({ providers: [provideMockStore()] });
            store = TestBed.inject(MockStore);
            store.overrideSelector(selectPhrase, 'moon');
        });
        // without this the overridden phrase leaked into search.selectors.spec ('moon' for ''), intermittently
        afterEach(() => store.resetSelectors());

        // overrideSelector changes the global selector for good; other spec files share it (test isolation).
        afterEach(() => store.resetSelectors());

        it('FR-027: the first page and its failure are announced once; later pages are not', () => {
            const a = announcer();
            const error = createAppError('network.offline', { status: 0 });
            const actions$: Observable<Action> = of(
                searchActions.batchLoaded({ batch: batch('moon', 1, 20_299), fetchedAt: 0 }),
                searchActions.batchLoaded({ batch: batch('moon', 2, 20_299), fetchedAt: 0 }),
                searchActions.batchFailed({ phrase: 'moon', page: 1, error }),
                searchActions.batchFailed({ phrase: 'moon', page: 2, error }),
            );
            searchEffects.announce(actions$, store as Store, a, logger()).subscribe();
            const spoken = spokenBy(a);
            expect(spoken).toHaveLength(2);
            expect(spoken[0]).toMatch(/20[\s,  ]?299/);
            expect(spoken[0]).toContain('moon');
            expect(spoken[1]).toContain(error.message);
        });

        it('FR-027: no matches is announced as such', () => {
            store.overrideSelector(selectPhrase, 'xqzv');
            store.refreshState();
            const a = announcer();
            searchEffects
                .announce(
                    of(searchActions.batchLoaded({ batch: batch('xqzv', 1, 0), fetchedAt: 0 })),
                    store as Store,
                    a,
                    logger(),
                )
                .subscribe();
            expect(spokenBy(a)[0]).toMatch(/no results/i);
        });

        it('FR-005: a late answer for a phrase the user has left is not announced (QA re-test)', () => {
            store.overrideSelector(selectPhrase, 'o');
            store.refreshState();
            const a = announcer();
            searchEffects
                .announce(
                    of(searchActions.batchLoaded({ batch: batch('oberon', 1, 5), fetchedAt: 0 })),
                    store as Store,
                    a,
                    logger(),
                )
                .subscribe();
            expect(spokenBy(a)).toEqual([]);
        });

        it('FR-027: a failed announcement is logged with the action, never thrown', async () => {
            const failing = {
                announce: vi.fn(() => Promise.reject(new Error('no live region'))),
            } as unknown as LiveAnnouncer;
            const log = logger();
            const error = createAppError('network.offline', { status: 0 });
            searchEffects
                .announce(
                    of(searchActions.batchFailed({ phrase: 'moon', page: 1, error })),
                    store as Store,
                    failing,
                    log,
                )
                .subscribe();
            await Promise.resolve();
            await Promise.resolve();
            expect(log.error).toHaveBeenCalledWith(
                'Announcement failed',
                expect.objectContaining({ action: searchActions.batchFailed.type }),
            );
        });
    });

    describe('PWA: offline search', () => {
        let mockStore: MockStore | null = null;
        // Selectors overridden by a MockStore stay overridden for other spec files unless reset (test isolation).
        afterEach(() => mockStore?.resetSelectors());

        it('FR-009, FR-010: offline, a search reads the saved results and makes no request', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = { search: vi.fn() } as unknown as NasaImagesApi;
                const saved = {
                    read: vi.fn(() => cold('-r|', { r: { batch: batch('moon', 1, 10), savedAt: 42 } })),
                } as unknown as SavedResults;
                const actions$ = hot('r', { r: searchActions.searchRequested({ phrase: 'moon' }) });
                expectObservable(searchEffects.loadFirstPage(actions$, api, OFFLINE, saved)).toBe('-l', {
                    l: searchActions.savedBatchLoaded({ batch: batch('moon', 1, 10), savedAt: 42 }),
                });
                scheduler.flush();
                expect(api.search).not.toHaveBeenCalled();
                expect(saved.read).toHaveBeenCalledWith('moon');
            });
        });

        it('FR-009: offline, a phrase without saved results gets savedBatchMissing, with no request and no retry', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = { search: vi.fn() } as unknown as NasaImagesApi;
                const saved = { read: vi.fn(() => cold('-n|', { n: null })) } as unknown as SavedResults;
                const actions$ = hot('r', { r: searchActions.searchRequested({ phrase: 'jupiter' }) });
                expectObservable(searchEffects.loadFirstPage(actions$, api, OFFLINE, saved)).toBe('-m', {
                    m: searchActions.savedBatchMissing({ phrase: 'jupiter' }),
                });
                scheduler.flush();
                expect(api.search).not.toHaveBeenCalled();
            });
        });

        it('FR-010: online, saved results are never read', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = {
                    search: vi.fn(() => cold('-b|', { b: { batch: batch('moon', 1, 10), fetchedAt: 7 } })),
                } as unknown as NasaImagesApi;
                const saved = { read: vi.fn() } as unknown as SavedResults;
                const actions$ = hot('r', { r: searchActions.searchRequested({ phrase: 'moon' }) });
                expectObservable(searchEffects.loadFirstPage(actions$, api, ONLINE, saved)).toBe('-l', {
                    l: searchActions.batchLoaded({ batch: batch('moon', 1, 10), fetchedAt: 7 }),
                });
                scheduler.flush();
                expect(saved.read).not.toHaveBeenCalled();
            });
        });

        it('FR-007: the first batch from the network is saved with its fetch time; later batches are not', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const saved = { save: vi.fn(() => Promise.resolve(true)) } as unknown as SavedResults;
                const actions$ = hot('ab', {
                    a: searchActions.batchLoaded({ batch: batch('moon', 1, 10), fetchedAt: 7 }),
                    b: searchActions.batchLoaded({ batch: batch('moon', 2, 10), fetchedAt: 8 }),
                });
                expectObservable(searchEffects.saveFirstBatch(actions$, saved)).toBe('');
                scheduler.flush();
                expect(saved.save).toHaveBeenCalledTimes(1);
                expect(saved.save).toHaveBeenCalledWith(batch('moon', 1, 10), 7);
            });
        });

        it('FR-008: once the history is loaded, saved results are kept for its 20 most recently used phrases', () => {
            scheduler.run(({ expectObservable }) => {
                const entry = (phrase: string, lastUsedAt: number): unknown => ({ phrase, lastUsedAt });
                const entries = Array.from({ length: 22 }, (_, index) => entry(`p${index}`, index));
                const store = TestBed.configureTestingModule({
                    providers: [
                        provideMockStore({
                            selectors: [
                                { selector: selectHistoryHydrated, value: true },
                                { selector: selectStoredEntries, value: entries },
                            ],
                        }),
                    ],
                }).inject(MockStore);
                mockStore = store;
                const saved = { keepOnly: vi.fn(() => Promise.resolve(true)) } as unknown as SavedResults;
                expectObservable(searchEffects.pruneSavedResults(store, saved, { ...DEFAULT_OFFLINE_CONFIG })).toBe('');
                scheduler.flush();
                expect(saved.keepOnly).toHaveBeenCalledTimes(1);
                expect(saved.keepOnly).toHaveBeenCalledWith(Array.from({ length: 20 }, (_, index) => `p${21 - index}`));
            });
        });

        it('FR-008: nothing is pruned before the history is loaded, so a slow start never empties the saved results', () => {
            scheduler.run(({ expectObservable }) => {
                const store = TestBed.configureTestingModule({
                    providers: [
                        provideMockStore({
                            selectors: [
                                { selector: selectHistoryHydrated, value: false },
                                { selector: selectStoredEntries, value: [] },
                            ],
                        }),
                    ],
                }).inject(MockStore);
                mockStore = store;
                const saved = { keepOnly: vi.fn() } as unknown as SavedResults;
                expectObservable(searchEffects.pruneSavedResults(store, saved, { ...DEFAULT_OFFLINE_CONFIG })).toBe('');
                scheduler.flush();
                expect(saved.keepOnly).not.toHaveBeenCalled();
            });
        });

        it('FR-009, User Story 2 scenario 6: the connection coming back is reported once per return', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const online$ = hot('t-f-t-t-f-t', { t: true, f: false });
                expectObservable(searchEffects.connectionReturned(online$)).toBe('----r-----r', {
                    r: searchActions.connectionReturned(),
                });
            });
        });
    });

    describe('PWA: thumbnails', () => {
        const row = (id: string, thumbnailUrl: string | null): SearchResult => ({
            id,
            title: id,
            dateCreated: '2020-01-01T00:00:00Z',
            center: null,
            thumbnailUrl,
            image: null,
        });
        const firstBatch = [row('a', 'https://t/a'), row('b', 'https://t/b')];
        const config: SearchConfig = { ...CONFIG, batchSize: 2 };

        let mockStore: MockStore | null = null;
        afterEach(() => mockStore?.resetSelectors());

        function storeWith(results: readonly SearchResult[]): MockStore {
            TestBed.configureTestingModule({
                providers: [provideMockStore({ selectors: [{ selector: selectResults, value: results }] })],
            });
            const store: MockStore = TestBed.inject(MockStore);
            mockStore = store;
            return store;
        }

        it('FR-011: a thumbnail shown online from the saved first batch is saved, once per session', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const images = { save: vi.fn(() => Promise.resolve(true)) } as unknown as OfflineImages;
                const actions$ = hot('aa', { a: searchActions.thumbnailShown({ url: 'https://t/a' }) });
                expectObservable(
                    searchEffects.saveThumbnail(actions$, storeWith(firstBatch), ONLINE, images, config, NEVER),
                ).toBe('');
                scheduler.flush();
                expect(images.save).toHaveBeenCalledTimes(1);
                expect(images.save).toHaveBeenCalledWith('thumbnail', 'thumbnail:https://t/a', 'https://t/a');
            });
        });

        it('FR-011: a thumbnail outside the first batch, or shown offline, is never downloaded for saving', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const images = { save: vi.fn(() => Promise.resolve(true)) } as unknown as OfflineImages;
                const store = storeWith([...firstBatch, row('c', 'https://t/c')]);
                const outside = hot('c', { c: searchActions.thumbnailShown({ url: 'https://t/c' }) });
                expectObservable(searchEffects.saveThumbnail(outside, store, ONLINE, images, config, NEVER)).toBe('');
                const offline = hot('a', { a: searchActions.thumbnailShown({ url: 'https://t/a' }) });
                expectObservable(searchEffects.saveThumbnail(offline, store, OFFLINE, images, config, NEVER)).toBe('');
                scheduler.flush();
                expect(images.save).not.toHaveBeenCalled();
            });
        });

        it('FR-011: a thumbnail the store dropped is forgotten, so showing its row again saves it again', () => {
            scheduler.run(({ hot, expectObservable }) => {
                const images = { save: vi.fn(() => Promise.resolve(true)) } as unknown as OfflineImages;
                const actions$ = hot('a---a', { a: searchActions.thumbnailShown({ url: 'https://t/a' }) });
                const removed$ = hot('--r', { r: ['thumbnail:https://t/a', 'image:x'] });
                expectObservable(
                    searchEffects.saveThumbnail(actions$, storeWith(firstBatch), ONLINE, images, config, removed$),
                ).toBe('');
                scheduler.flush();
                expect(images.save).toHaveBeenCalledTimes(2);
            });
        });

        it('FR-011: offline, the saved thumbnails of the saved rows are resolved to object URLs; missing ones are left out', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const images = {
                    source: vi.fn((key: string) =>
                        cold('-s|', { s: key === 'thumbnail:https://t/a' ? 'blob:a' : null }),
                    ),
                } as unknown as OfflineImages;
                const saved: SearchBatch = {
                    phrase: 'moon',
                    page: 1,
                    total: 3,
                    results: [...firstBatch, row('n', null)],
                };
                const actions$ = hot('l', { l: searchActions.savedBatchLoaded({ batch: saved, savedAt: 1 }) });
                expectObservable(searchEffects.resolveSavedThumbnails(actions$, images)).toBe('--r', {
                    r: searchActions.savedThumbnailsResolved({ phrase: 'moon', sources: { 'https://t/a': 'blob:a' } }),
                });
                scheduler.flush();
                expect(images.source).toHaveBeenCalledTimes(2);
            });
        });
    });
});
