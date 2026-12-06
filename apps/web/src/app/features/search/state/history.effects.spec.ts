import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { NEVER, of, shareReplay } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { DeviceCopyGate } from '../../../core/auth/device-copy-gate';
import { DEFAULT_HISTORY_CONFIG } from '../../../core/config/history-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { HistoryStorage } from '../data/history-storage';
import { RememberedQuery } from '../data/history.models';

import { historyActions } from './history.actions';
import { historyEffects } from './history.effects';
import { selectAllEntries, selectStoredEntries } from './history.selectors';
import { searchActions } from './search.actions';
import { selectPhrase } from './search.selectors';

const T0 = 1_700_000_000_000;
const entry = (phrase: string): RememberedQuery => ({
    phrase,
    words: phrase.split(' '),
    firstUsedAt: T0,
    lastUsedAt: T0,
    useCount: 1,
    openCount: 0,
    lastMatchCount: 5,
});

/** A device whose copy may be shown at once (sync FR-017's gate, open). */
const OPEN = new DeviceCopyGate();
const LOGGER = { warn: () => undefined, error: () => undefined } as unknown as AppLogger;

describe('history effects', () => {
    let scheduler: TestScheduler;
    let store: MockStore;

    beforeEach(() => {
        scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
        TestBed.configureTestingModule({ providers: [provideMockStore()] });
        store = TestBed.inject(MockStore);
    });

    // overrideSelector changes the global selector for good; other spec files share it (test isolation).
    afterEach(() => store.resetSelectors());

    it('FR-021: the history is restored from storage the moment the effects start, once', () => {
        const storage = { load: vi.fn(() => [entry('moon')]), save: vi.fn() } as unknown as HistoryStorage;
        scheduler.run(({ expectObservable }) => {
            expectObservable(historyEffects.hydrate(storage, OPEN)).toBe('(h|)', {
                h: historyActions.hydrated({ entries: [entry('moon')] }),
            });
        });
        expect(storage.load).toHaveBeenCalledTimes(1);
    });

    it("sync FR-017: an account's copy waits for sync to say it may be shown, and nothing is written over it meanwhile", () => {
        const storage = { load: vi.fn(() => [entry('moon')]), save: vi.fn() } as unknown as HistoryStorage;
        const gate = new DeviceCopyGate();
        gate.hold();
        const seen = vi.fn();
        historyEffects.hydrate(storage, gate).subscribe(seen);
        store.overrideSelector(selectAllEntries, [entry('mars')]);
        store.overrideSelector(selectStoredEntries, [entry('mars')]);
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('r', { r: historyActions.removed({ phrase: 'moon' }) });
            historyEffects
                .persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, NEVER, gate, LOGGER)
                .subscribe();
            flush();
        });
        expect(seen).not.toHaveBeenCalled();
        expect(storage.save).not.toHaveBeenCalled();
        gate.release();
        expect(seen).toHaveBeenCalledWith(historyActions.hydrated({ entries: [entry('moon')] }));
    });

    it('FR-021 (sync web review, 2026-12-04): a history the browser refuses to save is said once per run of refusals', () => {
        const results = [false, false, true, false];
        const storage = {
            load: vi.fn(() => []),
            save: vi.fn(() => results.shift() ?? true),
        } as unknown as HistoryStorage;
        const warn = vi.fn();
        const logger = { warn, error: vi.fn() } as unknown as AppLogger;
        store.overrideSelector(selectAllEntries, [entry('moon')]);
        store.overrideSelector(selectStoredEntries, [entry('moon')]);
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('r 1s r 1s r 1s r', { r: historyActions.removed({ phrase: 'mars' }) });
            historyEffects
                .persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, NEVER, OPEN, logger)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(4);
        expect(warn).toHaveBeenCalledTimes(2);
        expect(warn).toHaveBeenCalledWith(
            'The query history could not be saved in this browser; it is kept for this page only',
        );
    });

    it('FR-021: storage is read on subscription, not when the effect is built', () => {
        const storage = { load: vi.fn(() => []), save: vi.fn() } as unknown as HistoryStorage;
        historyEffects.hydrate(storage, OPEN);
        expect(storage.load).not.toHaveBeenCalled();
    });

    it('FR-025 (added 2026-12-03): a change made in another tab re-hydrates this one from storage', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const storage = {
                load: vi.fn(() => [entry('venus')]),
                save: vi.fn(),
                changes: () => hot<void>('--c', { c: undefined }),
            } as unknown as HistoryStorage;
            expectObservable(historyEffects.sync(storage, of(false), OPEN)).toBe('--h', {
                h: historyActions.hydrated({ entries: [entry('venus')] }),
            });
        });
    });

    it("sync FR-010: another tab's change waits for the suggestion panel to close, then the latest copy is read", () => {
        scheduler.run(({ hot, expectObservable }) => {
            const storage = {
                load: vi.fn(() => [entry('venus')]),
                save: vi.fn(),
                changes: () => hot<void>('--c-c', { c: undefined }),
            } as unknown as HistoryStorage;
            // A store selector replays its current value to every subscriber.
            const open$ = hot('o-----c', { o: true, c: false }).pipe(shareReplay(1));
            open$.subscribe();
            expectObservable(historyEffects.sync(storage, open$, OPEN)).toBe('------h', {
                h: historyActions.hydrated({ entries: [entry('venus')] }),
            });
        });
    });

    it('sync QA 2026-12-05 BUG 2 (FR-017, FR-021, SC-010): a copy removed by another tab leaves the open suggestion panel at once', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const storage = {
                load: vi.fn(() => []),
                save: vi.fn(),
                changes: () => hot('--r', { r: 'removed' }),
            } as unknown as HistoryStorage;
            // The panel stays open: an ordinary change would wait for it (sync FR-010); a removal does not.
            const open$ = hot('o', { o: true }).pipe(shareReplay(1));
            open$.subscribe();
            expectObservable(historyEffects.sync(storage, open$, OPEN)).toBe('--h', {
                h: historyActions.hydrated({ entries: [] }),
            });
        });
    });

    it('sync FR-009: phrases applied from the account are written to storage; the panel is not', () => {
        store.overrideSelector(selectAllEntries, [entry('moon')]);
        store.overrideSelector(selectStoredEntries, [entry('moon')]);
        const storage = { save: vi.fn(() => true) } as unknown as HistoryStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('o-r', {
                o: historyActions.suggestionsToggled({ open: true }),
                r: historyActions.remoteApplied({ upserts: [], removals: ['venus'] }),
            });
            historyEffects
                .persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, NEVER, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
    });

    it('sync FR-010 (changed 2026-12-04): phrases held back from the open panel are written at once, with the entries shown', () => {
        store.overrideSelector(selectAllEntries, [entry('mars')]);
        store.overrideSelector(selectStoredEntries, [entry('mars'), entry('moon')]);
        const storage = { save: vi.fn(() => true) } as unknown as HistoryStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('o-h', {
                o: historyActions.suggestionsToggled({ open: true }),
                h: historyActions.remoteHeld({ upserts: [], removals: [] }),
            });
            historyEffects
                .persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, NEVER, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledExactlyOnceWith([entry('mars'), entry('moon')]);
    });

    it('FR-001: a search that succeeded is remembered; empty and failed searches are not', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('s-e-f', {
                s: searchActions.searchSucceeded({ phrase: 'moon', total: 412, at: T0 }),
                e: searchActions.searchEmpty({ phrase: 'xqzv', at: T0 }),
                f: searchActions.batchFailed({
                    phrase: 'mars',
                    page: 1,
                    error: { code: 'network.offline', message: 'x', retryable: true },
                }),
            });
            expectObservable(historyEffects.remember(actions$, () => T0)).toBe('r', {
                r: historyActions.remembered({ phrase: 'moon', matchCount: 412, at: T0 }),
            });
        });
    });

    it('PWA FR-005: an offline search that shows saved results is remembered like a search with matches', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const saved = { phrase: 'moon', page: 1, total: 412, results: [] };
            const actions$ = hot('se', {
                s: searchActions.savedBatchLoaded({ batch: saved, savedAt: T0 - 1000 }),
                e: searchActions.savedBatchLoaded({ batch: { ...saved, phrase: 'none', total: 0 }, savedAt: T0 }),
            });
            expectObservable(historyEffects.remember(actions$, () => T0 + 5)).toBe('r', {
                r: historyActions.remembered({ phrase: 'moon', matchCount: 412, at: T0 + 5 }),
            });
        });
    });

    it('PWA FR-009: an offline search with nothing saved is never remembered', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('m', { m: searchActions.savedBatchMissing({ phrase: 'jupiter' }) });
            expectObservable(historyEffects.remember(actions$, () => T0)).toBe('');
        });
    });

    it('FR-006: opening an image weighs the current phrase when it is remembered', () => {
        store.overrideSelector(selectPhrase, 'moon');
        store.overrideSelector(selectAllEntries, [entry('moon')]);
        store.overrideSelector(selectStoredEntries, [entry('moon')]);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            expectObservable(historyEffects.weigh(actions$, store as Store, () => T0 + 7)).toBe('o', {
                o: historyActions.imageOpened({ phrase: 'moon', at: T0 + 7 }),
            });
        });
    });

    it('FR-006: opening an image from a phrase that is not remembered weighs nothing', () => {
        store.overrideSelector(selectPhrase, 'xqzv');
        store.overrideSelector(selectAllEntries, [entry('moon')]);
        store.overrideSelector(selectStoredEntries, [entry('moon')]);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            expectObservable(historyEffects.weigh(actions$, store as Store, () => T0)).toBe('');
        });
    });

    it('QA BUG-3 (Edge Cases): an empty search for a remembered phrase zeroes its match count; other empty searches do nothing', () => {
        store.overrideSelector(selectAllEntries, [entry('zzqx frumble')]);
        store.overrideSelector(selectStoredEntries, [entry('zzqx frumble')]);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('a-b', {
                a: searchActions.searchEmpty({ phrase: 'zzqx frumble', at: T0 }),
                b: searchActions.searchEmpty({ phrase: 'xqzv', at: T0 }),
            });
            expectObservable(historyEffects.unmatched(actions$, store as Store)).toBe('m', {
                m: historyActions.matchesLost({ phrase: 'zzqx frumble', at: T0, used: false }),
            });
        });
    });

    it('FR-014 (changed 2026-12-03): the empty search of a phrase the user just chose is a use; a typed one, or a later one, is not', () => {
        store.overrideSelector(selectAllEntries, [entry('zzqx frumble')]);
        store.overrideSelector(selectStoredEntries, [entry('zzqx frumble')]);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('-p-e-t-f', {
                p: searchActions.inputChanged({ raw: '  ZZQX  frumble ', immediate: true }),
                e: searchActions.searchEmpty({ phrase: 'zzqx frumble', at: T0 }),
                t: searchActions.inputChanged({ raw: 'zzqx frumble', immediate: false }),
                f: searchActions.searchEmpty({ phrase: 'zzqx frumble', at: T0 + 5 }),
            });
            expectObservable(historyEffects.unmatched(actions$, store as Store)).toBe('---u---n', {
                u: historyActions.matchesLost({ phrase: 'zzqx frumble', at: T0, used: true }),
                n: historyActions.matchesLost({ phrase: 'zzqx frumble', at: T0 + 5, used: false }),
            });
        });
    });

    it('QA BUG-3: a zeroed match count is written to storage like any other change', () => {
        store.overrideSelector(selectAllEntries, [entry('moon')]);
        store.overrideSelector(selectStoredEntries, [entry('moon')]);
        const storage = { load: vi.fn(() => []), save: vi.fn() } as unknown as HistoryStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('a', { a: historyActions.matchesLost({ phrase: 'moon', at: T0, used: false }) });
            historyEffects
                .persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, NEVER, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
    });

    it('FR-021: a burst of history changes is written once, after the debounce, with the current entries', () => {
        store.overrideSelector(selectAllEntries, [entry('moon'), entry('mars')]);
        store.overrideSelector(selectStoredEntries, [entry('moon'), entry('mars')]);
        const storage = { load: vi.fn(() => []), save: vi.fn() } as unknown as HistoryStorage;
        scheduler.run(({ hot, expectObservable, flush }) => {
            const actions$ = hot('a 10ms b 10ms c', {
                a: historyActions.remembered({ phrase: 'moon', matchCount: 1, at: T0 }),
                b: historyActions.imageOpened({ phrase: 'moon', at: T0 }),
                c: historyActions.removed({ phrase: 'mars' }),
            });
            expectObservable(
                historyEffects.persist(
                    actions$,
                    store as Store,
                    storage,
                    { ...DEFAULT_HISTORY_CONFIG, persistDebounceMs: 250 },
                    NEVER,
                    OPEN,
                    LOGGER,
                ),
            ).toBe('272ms x', { x: [historyActions.removed({ phrase: 'mars' }), [entry('moon'), entry('mars')]] });
            flush();
            expect(storage.save).toHaveBeenCalledTimes(1);
            expect(storage.save).toHaveBeenCalledWith([entry('moon'), entry('mars')]);
        });
    });

    it('QA re-test BUG-1 (FR-021): a change still waiting for the debounce is written the moment the page is left', () => {
        store.overrideSelector(selectAllEntries, [entry('nebula')]);
        store.overrideSelector(selectStoredEntries, [entry('nebula')]);
        const storage = { load: vi.fn(() => []), save: vi.fn() } as unknown as HistoryStorage;
        scheduler.run(({ hot, expectObservable, flush }) => {
            const actions$ = hot('r', { r: historyActions.removed({ phrase: 'comet tail' }) });
            const leave$ = hot<void>('50ms l', { l: undefined });
            expectObservable(
                historyEffects.persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, leave$, OPEN, LOGGER),
            ).toBe('50ms x', { x: [historyActions.removed({ phrase: 'comet tail' }), [entry('nebula')]] });
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
    });

    it('QA re-test BUG-1 (FR-021): leaving with nothing pending writes nothing', () => {
        store.overrideSelector(selectAllEntries, [entry('nebula')]);
        store.overrideSelector(selectStoredEntries, [entry('nebula')]);
        const storage = { load: vi.fn(() => []), save: vi.fn() } as unknown as HistoryStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('r', { r: historyActions.removed({ phrase: 'comet tail' }) });
            const leave$ = hot<void>('400ms l', { l: undefined });
            historyEffects
                .persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, leave$, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
    });

    it('FR-020: clearing the history asks first and clears only after a yes', () => {
        const dialog = { confirm: vi.fn(() => of(true)) };
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('c', { c: historyActions.clearRequested() });
            expectObservable(historyEffects.confirmClear(actions$, dialog)).toBe('x', {
                x: historyActions.cleared(),
            });
        });
        expect(dialog.confirm).toHaveBeenCalledTimes(1);
        expect(dialog.confirm).toHaveBeenCalledWith(expect.objectContaining({ confirmLabel: 'Clear' }));
    });

    it('FR-020: a no, Escape or the backdrop clears nothing', () => {
        const dialog = { confirm: vi.fn(() => of(false)) };
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('c', { c: historyActions.clearRequested() });
            expectObservable(historyEffects.confirmClear(actions$, dialog)).toBe('');
        });
    });

    it('FR-020: a second request while the question is open is ignored', () => {
        const confirm = vi.fn();
        scheduler.run(({ hot, cold, expectObservable }) => {
            confirm.mockImplementation(() => cold('--y|', { y: true }));
            const actions$ = hot('c-c', { c: historyActions.clearRequested() });
            expectObservable(historyEffects.confirmClear(actions$, { confirm })).toBe('--x', {
                x: historyActions.cleared(),
            });
        });
        expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('FR-021: hydration itself is not written back', () => {
        store.overrideSelector(selectAllEntries, []);
        store.overrideSelector(selectStoredEntries, []);
        const storage = { load: vi.fn(() => []), save: vi.fn() } as unknown as HistoryStorage;
        scheduler.run(({ hot, expectObservable, flush }) => {
            const actions$ = hot('h', { h: historyActions.hydrated({ entries: [] }) });
            expectObservable(
                historyEffects.persist(actions$, store as Store, storage, DEFAULT_HISTORY_CONFIG, NEVER, OPEN, LOGGER),
            ).toBe('');
            flush();
            expect(storage.save).not.toHaveBeenCalled();
        });
    });
});
