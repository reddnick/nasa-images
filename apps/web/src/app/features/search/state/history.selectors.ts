import { createFeatureSelector, createSelector } from '@ngrx/store';

import { IndexEntry, RememberedQuery } from '../data/history.models';

import { HISTORY_FEATURE_KEY, historyAdapter, HistoryState, withRemote } from './history.reducer';

export const selectHistoryState = createFeatureSelector<HistoryState>(HISTORY_FEATURE_KEY);

const { selectAll } = historyAdapter.getSelectors();

export const selectHistoryHydrated = createSelector(selectHistoryState, state => state.hydrated);

/** Sync FR-010: the suggestion panel is open; phrases from elsewhere wait for it to close. */
export const selectSuggestionsOpen = createSelector(selectHistoryState, state => state.suggestionsOpen);

/**
 * PWA FR-015 (changed 2026-12-06, owner: "Busy only after interaction"): the panel is open and the user has
 * interacted with it — only then does it hold a new version back. A panel opened by the start-up focus alone
 * does not.
 */
export const selectSuggestionsInUse = createSelector(
    selectHistoryState,
    state => state.suggestionsOpen && state.suggestionsUsed,
);

export const selectAllEntries = createSelector(selectHistoryState, selectAll);

/**
 * FR-021, sync FR-010 (changed 2026-12-04): what the storage keeps — the entries shown, with the phrases from
 * the account this tab holds back from its display, so the other tabs see them at once.
 */
export const selectStoredEntries = createSelector(selectHistoryState, (state): RememberedQuery[] =>
    selectAll(state.heldRemote === null ? state : withRemote(state, state.heldRemote)),
);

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
