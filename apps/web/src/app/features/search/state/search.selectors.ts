import { createFeatureSelector, createSelector, MemoizedSelector } from '@ngrx/store';

import { AppError } from '../../../core/error/app-error';
import { SearchResult } from '../data/search.models';

import { SEARCH_FEATURE_KEY, searchAdapter, SearchState, Tail } from './search.reducer';

export const selectSearchState = createFeatureSelector<SearchState>(SEARCH_FEATURE_KEY);

export const selectStatus = createSelector(selectSearchState, state => state.status);

export const selectPhrase = createSelector(selectSearchState, state => (state.status === 'idle' ? '' : state.phrase));

export const selectError = createSelector(selectSearchState, (state): AppError | null =>
    state.status === 'error' ? state.error : null,
);

const EMPTY_ENTITY_STATE = searchAdapter.getInitialState();
const EMPTY_RESULTS: readonly SearchResult[] = [];
const { selectAll, selectEntities } = searchAdapter.getSelectors();

/**
 * Memoised on the entity collection, not on the whole state: a tail or
 * scroll-index change must not hand the virtual list a new array (FR-013).
 */
const selectResultsEntityState = createSelector(selectSearchState, state =>
    state.status === 'ready' ? state.results : EMPTY_ENTITY_STATE,
);

export const selectResults = createSelector(selectResultsEntityState, (entityState): readonly SearchResult[] =>
    entityState === EMPTY_ENTITY_STATE ? EMPTY_RESULTS : selectAll(entityState),
);

const selectResultEntities = createSelector(selectResultsEntityState, selectEntities);

/** FR-023: the viewer is opened with a row looked up by id. */
export const selectResultById = (id: string): MemoizedSelector<object, SearchResult | null> =>
    createSelector(selectResultEntities, entities => entities[id] ?? null);

export const selectTotal = createSelector(selectSearchState, (state): number | null =>
    state.status === 'ready' ? state.total : null,
);

export const selectTail = createSelector(selectSearchState, (state): Tail | null =>
    state.status === 'ready' ? state.tail : null,
);

/** FR-010: "50 of 20 299". */
export const selectCounts = createSelector(selectSearchState, (state): { loaded: number; total: number } | null =>
    state.status === 'ready' ? { loaded: state.results.ids.length, total: state.total } : null,
);

/** FR-009: what the load effect needs to decide whether and what to fetch next. */
export const selectLoadRequest = createSelector(
    selectSearchState,
    (state): { phrase: string; nextPage: number; tail: Tail['kind'] } | null =>
        state.status === 'ready' ? { phrase: state.phrase, nextPage: state.nextPage, tail: state.tail.kind } : null,
);

/** FR-021: restored when the page is shown again. */
export const selectScrollIndex = createSelector(selectSearchState, state =>
    state.status === 'ready' ? state.scrollIndex : 0,
);

/** PWA FR-009: when the list on screen was fetched, if it came from saved results; null otherwise. */
export const selectSavedAt = createSelector(selectSearchState, (state): number | null =>
    state.status === 'ready' ? state.savedAt : null,
);

const NO_SAVED_THUMBNAILS: Readonly<Record<string, string>> = {};

/** PWA FR-011: asset URL → object URL of a saved thumbnail shown offline. */
export const selectSavedThumbnails = createSelector(selectSearchState, (state): Readonly<Record<string, string>> =>
    state.status === 'ready' ? state.savedThumbnails : NO_SAVED_THUMBNAILS,
);
