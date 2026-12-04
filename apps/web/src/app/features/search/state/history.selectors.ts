import { createFeatureSelector, createSelector } from '@ngrx/store';

import { IndexEntry, RememberedQuery } from '../data/history.models';

import { HISTORY_FEATURE_KEY, historyAdapter, HistoryState } from './history.reducer';

export const selectHistoryState = createFeatureSelector<HistoryState>(HISTORY_FEATURE_KEY);

const { selectAll } = historyAdapter.getSelectors();

export const selectHistoryHydrated = createSelector(selectHistoryState, state => state.hydrated);

/** Sync FR-010: the suggestion panel is open; phrases from elsewhere wait for it to close. */
export const selectSuggestionsOpen = createSelector(selectHistoryState, state => state.suggestionsOpen);

export const selectAllEntries = createSelector(selectHistoryState, selectAll);

export const selectHistoryCount = createSelector(selectHistoryState, state => state.ids.length);

/** FR-011: the most recently used first. */
export const selectEntriesByRecency = createSelector(selectAllEntries, (entries): readonly RememberedQuery[] =>
    [...entries].sort((a, b) => b.lastUsedAt - a.lastUsedAt),
);

/**
 * FR-024: what the suggestion engine needs, rebuilt only when the entries
 * change — memoised on the collection, so a keystroke never recomputes it.
 */
export const selectWordIndex = createSelector(selectAllEntries, (entries): readonly IndexEntry[] =>
    entries.map(entry => ({
        phrase: entry.phrase,
        words: entry.words,
        weight: entry.useCount + entry.openCount,
        lastUsedAt: entry.lastUsedAt,
    })),
);
