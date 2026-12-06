import { Action } from '@ngrx/store';

import { historyActions } from './history.actions';
import { createHistoryReducer, HISTORY_FEATURE_KEY, HistoryState, initialHistoryState } from './history.reducer';
import {
    selectAllEntries,
    selectEntriesByRecency,
    selectHistoryCount,
    selectHistoryHydrated,
    selectSuggestionsInUse,
    selectSuggestionsOpen,
    selectWordIndex,
} from './history.selectors';

const T0 = 1_700_000_000_000;
const reducer = createHistoryReducer({ maxEntries: 100, prefixWindowMs: 10_000 });
const reduce = (...actions: Action[]): HistoryState =>
    actions.reduce((state, action) => reducer(state, action), initialHistoryState);
const root = (history: HistoryState, extra: object = {}): object => ({ [HISTORY_FEATURE_KEY]: history, ...extra });

const remembered = reduce(
    historyActions.remembered({ phrase: 'moon', matchCount: 10, at: T0 }),
    historyActions.remembered({ phrase: 'mars rover', matchCount: 3, at: T0 + 1_000 }),
    historyActions.remembered({ phrase: 'moon', matchCount: 10, at: T0 + 2_000 }),
    historyActions.imageOpened({ phrase: 'mars rover', at: T0 + 3_000 }),
);

describe('history selectors', () => {
    it('FR-011: entries by recency put the most recently used first', () => {
        expect(selectEntriesByRecency(root(remembered)).map(e => e.phrase)).toEqual(['mars rover', 'moon']);
    });

    it('FR-010, FR-024: the word index carries words and the weight of use plus opened images', () => {
        expect(selectWordIndex(root(remembered))).toEqual([
            { phrase: 'moon', words: ['moon'], weight: 2, lastUsedAt: T0 + 2_000 },
            { phrase: 'mars rover', words: ['mars', 'rover'], weight: 2, lastUsedAt: T0 + 3_000 },
        ]);
    });

    it('FR-024: the index keeps its reference while the entries do not change', () => {
        const before = selectWordIndex(root(remembered, { other: 1 }));
        const after = selectWordIndex(root(remembered, { other: 2 }));
        expect(after).toBe(before);
        const changed = selectWordIndex(root(reducer(remembered, historyActions.removed({ phrase: 'moon' }))));
        expect(changed).not.toBe(before);
    });

    it('FR-021: hydrated flag and count read straight from the state', () => {
        expect(selectHistoryHydrated(root(remembered))).toBe(false);
        expect(selectHistoryHydrated(root(reducer(remembered, historyActions.hydrated({ entries: [] }))))).toBe(true);
        expect(selectHistoryCount(root(remembered))).toBe(2);
        expect(selectAllEntries(root(initialHistoryState))).toEqual([]);
    });

    it('sync FR-010: whether the suggestion panel is open', () => {
        expect(selectSuggestionsOpen(root(remembered))).toBe(false);
        const open = reducer(remembered, historyActions.suggestionsToggled({ open: true }));
        expect(selectSuggestionsOpen(root(open))).toBe(true);
    });

    it('PWA FR-015 (changed 2026-12-06): the list is in use only while open and once the user has used it', () => {
        const open = reduce(historyActions.suggestionsToggled({ open: true }));
        expect(selectSuggestionsInUse(root(open))).toBe(false);
        const used = reducer(open, historyActions.suggestionsUsed());
        expect(selectSuggestionsInUse(root(used))).toBe(true);
        expect(selectSuggestionsInUse(root(reducer(used, historyActions.suggestionsToggled({ open: false }))))).toBe(
            false,
        );
    });
});
