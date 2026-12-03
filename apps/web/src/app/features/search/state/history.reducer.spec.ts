import { Action } from '@ngrx/store';

import { RememberedQuery } from '../data/history.models';

import { historyActions } from './history.actions';
import { createHistoryReducer, HistoryState, initialHistoryState } from './history.reducer';

const T0 = 1_700_000_000_000;

/** maxEntries 3 keeps the eviction fixtures small; the prefix window is the real 10 s. */
const reducer = createHistoryReducer({ maxEntries: 3, prefixWindowMs: 10_000 });

function reduce(...actions: Action[]): HistoryState {
    return actions.reduce((state, action) => reducer(state, action), initialHistoryState);
}

const remember = (phrase: string, at: number, matchCount = 10): Action =>
    historyActions.remembered({ phrase, matchCount, at });

const entry = (state: HistoryState, phrase: string): RememberedQuery | undefined => state.entities[phrase];
const phrases = (state: HistoryState): readonly string[] => state.ids as string[];

describe('history reducer', () => {
    it('starts empty and not hydrated', () => {
        expect(reduce()).toMatchObject({ ids: [], hydrated: false, lastRemembered: null });
    });

    it('FR-001, FR-005: a completed search with matches is remembered with its words, times and counts', () => {
        const state = reduce(remember('moon landing', T0, 412));
        expect(entry(state, 'moon landing')).toEqual({
            phrase: 'moon landing',
            words: ['moon', 'landing'],
            firstUsedAt: T0,
            lastUsedAt: T0,
            useCount: 1,
            openCount: 0,
            lastMatchCount: 412,
        });
    });

    it('FR-002: the same phrase again refreshes the record instead of duplicating it', () => {
        const state = reduce(remember('moon', T0, 10), remember('moon', T0 + 60_000, 12));
        expect(phrases(state)).toEqual(['moon']);
        expect(entry(state, 'moon')).toMatchObject({
            useCount: 2,
            lastUsedAt: T0 + 60_000,
            lastMatchCount: 12,
            firstUsedAt: T0,
        });
    });

    it('FR-003: a phrase that extends the one remembered just before replaces it', () => {
        const state = reduce(remember('moo', T0), remember('moon', T0 + 5_000));
        expect(phrases(state)).toEqual(['moon']);
    });

    it('FR-003: no replacement outside the window, for a used-again phrase, or when it is not a prefix', () => {
        expect(phrases(reduce(remember('moo', T0), remember('moon', T0 + 10_000)))).toEqual(['moo', 'moon']);
        expect(phrases(reduce(remember('moo', T0), remember('moo', T0 + 1_000), remember('moon', T0 + 2_000)))).toEqual(
            ['moo', 'moon'],
        );
        expect(phrases(reduce(remember('moon', T0), remember('moo', T0 + 1_000)))).toEqual(['moon', 'moo']);
        expect(phrases(reduce(remember('mars', T0), remember('moon', T0 + 1_000)))).toEqual(['mars', 'moon']);
    });

    it('FR-003 (changed 2026-12-03): typing on to an already remembered phrase also removes the half-typed one', () => {
        const state = reduce(
            remember('moon landing', T0 - 60_000),
            remember('mo', T0),
            remember('moon landing', T0 + 3_000),
        );
        expect(phrases(state)).toEqual(['moon landing']);
        expect(entry(state, 'moon landing')).toMatchObject({ useCount: 2, lastUsedAt: T0 + 3_000 });
        expect(state.lastRemembered).toEqual({ phrase: 'moon landing', at: T0 + 3_000 });
    });

    it('FR-003 (changed 2026-12-03): the same limits hold for a refreshed phrase — window, single use, prefix', () => {
        const base = [remember('saturn rings', T0 - 60_000)];
        expect(phrases(reduce(...base, remember('sat', T0), remember('saturn rings', T0 + 10_000)))).toEqual([
            'saturn rings',
            'sat',
        ]);
        expect(
            phrases(
                reduce(...base, remember('sat', T0), remember('sat', T0 + 1_000), remember('saturn rings', T0 + 2_000)),
            ),
        ).toEqual(['saturn rings', 'sat']);
        expect(phrases(reduce(...base, remember('mars', T0), remember('saturn rings', T0 + 1_000)))).toEqual([
            'saturn rings',
            'mars',
        ]);
    });

    it('FR-003: a removed phrase cannot be "the one remembered just before"', () => {
        const state = reduce(
            remember('moo', T0),
            historyActions.removed({ phrase: 'moo' }),
            remember('moon', T0 + 1_000),
        );
        expect(phrases(state)).toEqual(['moon']);
    });

    it('FR-004: past the maximum, the least recently used phrase is dropped first', () => {
        const state = reduce(
            remember('a', T0),
            remember('b', T0 + 1_000),
            remember('c', T0 + 2_000),
            remember('a', T0 + 3_000), // a is now the most recently used; b is the oldest
            remember('d', T0 + 4_000),
        );
        expect([...phrases(state)].sort()).toEqual(['a', 'c', 'd']);
    });

    it('FR-004: eviction never drops the phrase that was just remembered', () => {
        const state = reduce(
            remember('a', T0 + 5_000),
            remember('b', T0 + 6_000),
            remember('c', T0 + 7_000),
            remember('d', T0),
        );
        expect(entry(state, 'd')).toBeDefined();
        expect(entry(state, 'a')).toBeUndefined();
    });

    it('FR-006: opening an image counts as an extra use of the current phrase', () => {
        const state = reduce(remember('moon', T0), historyActions.imageOpened({ phrase: 'moon', at: T0 + 500 }));
        expect(entry(state, 'moon')).toMatchObject({ openCount: 1, useCount: 1, lastUsedAt: T0 + 500 });
    });

    it('FR-006: opening an image from a phrase that is not remembered changes nothing', () => {
        const before = reduce(remember('moon', T0));
        expect(reducer(before, historyActions.imageOpened({ phrase: 'xqzv', at: T0 }))).toBe(before);
    });

    it('QA BUG-3 (Edge Cases): a remembered phrase that now finds nothing keeps its record with a match count of zero', () => {
        const before = reduce(remember('zzqx frumble', T0, 7), remember('zzqx frumble', T0 + 20_000, 7));
        const after = reducer(
            before,
            historyActions.matchesLost({ phrase: 'zzqx frumble', at: T0 + 30_000, used: false }),
        );
        expect(entry(after, 'zzqx frumble')).toEqual({ ...entry(before, 'zzqx frumble'), lastMatchCount: 0 });
        expect(
            reducer(after, historyActions.matchesLost({ phrase: 'not remembered', at: T0 + 30_000, used: true })),
        ).toBe(after);
    });

    it('FR-014 (changed 2026-12-03): a chosen phrase that now finds nothing still counts as a use', () => {
        const before = reduce(remember('zzqx frumble', T0, 7));
        const after = reducer(
            before,
            historyActions.matchesLost({ phrase: 'zzqx frumble', at: T0 + 30_000, used: true }),
        );
        expect(entry(after, 'zzqx frumble')).toMatchObject({ useCount: 2, lastUsedAt: T0 + 30_000, lastMatchCount: 0 });
    });

    it('FR-019, FR-020: a phrase can be removed and the whole history cleared', () => {
        const two = reduce(remember('moon', T0), remember('mars', T0 + 1_000));
        expect(phrases(reducer(two, historyActions.removed({ phrase: 'moon' })))).toEqual(['mars']);
        const cleared = reducer(two, historyActions.cleared());
        expect(phrases(cleared)).toEqual([]);
        expect(cleared.lastRemembered).toBeNull();
    });

    it('FR-021: hydration replaces whatever was there and marks the history as hydrated', () => {
        const loaded: RememberedQuery[] = [
            {
                phrase: 'saturn',
                words: ['saturn'],
                firstUsedAt: T0,
                lastUsedAt: T0,
                useCount: 3,
                openCount: 1,
                lastMatchCount: 7,
            },
        ];
        const state = reduce(remember('moon', T0), historyActions.hydrated({ entries: loaded }));
        expect(phrases(state)).toEqual(['saturn']);
        expect(state.hydrated).toBe(true);
    });

    it('FR-004, FR-022 (review): hydration past the maximum keeps the most recently used entries, in their order', () => {
        const stored = (phrase: string, lastUsedAt: number): RememberedQuery => ({
            phrase,
            words: [phrase],
            firstUsedAt: T0,
            lastUsedAt,
            useCount: 1,
            openCount: 0,
            lastMatchCount: 1,
        });
        const loaded = [
            stored('a', T0 + 4),
            stored('b', T0),
            stored('c', T0 + 2),
            stored('d', T0 + 1),
            stored('e', T0 + 3),
        ];
        const state = reduce(historyActions.hydrated({ entries: loaded }));
        expect(phrases(state)).toEqual(['a', 'c', 'e']);
    });

    it('ignores actions meant for other features', () => {
        const before = reduce(remember('moon', T0));
        expect(reducer(before, { type: '[Search] Load More' })).toBe(before);
    });
});
