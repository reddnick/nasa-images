import { Action } from '@ngrx/store';

import { createAppError } from '../../../core/error/app-error';
import { SearchBatch, SearchResult } from '../data/search.models';

import { searchActions } from './search.actions';
import { createSearchReducer, initialSearchState, SEARCH_FEATURE_KEY, SearchState } from './search.reducer';
import {
    selectCounts,
    selectError,
    selectLoadRequest,
    selectPhrase,
    selectResultById,
    selectResults,
    selectSavedAt,
    selectSavedThumbnails,
    selectScrollIndex,
    selectStatus,
    selectTail,
} from './search.selectors';

const result = (id: string): SearchResult => ({
    id,
    title: `Title ${id}`,
    dateCreated: '2020-01-01T00:00:00Z',
    center: null,
    thumbnailUrl: null,
    image: null,
});

const batch = (phrase: string, page: number, total: number, ids: readonly string[]): SearchBatch => ({
    phrase,
    page,
    total,
    results: ids.map(result),
});

const reducer = createSearchReducer({ batchSize: 50, browseCap: 10_000 });

function reduce(...actions: Action[]): SearchState {
    return actions.reduce((state, action) => reducer(state, action), initialSearchState);
}

const root = (search: SearchState): { [SEARCH_FEATURE_KEY]: SearchState } => ({ [SEARCH_FEATURE_KEY]: search });

const ready = reduce(
    searchActions.searchRequested({ phrase: 'moon' }),
    searchActions.batchLoaded({ batch: batch('moon', 1, 120, ['b', 'a', 'c']), fetchedAt: 0 }),
);

describe('search selectors', () => {
    it('FR-008: results come out in source order', () => {
        expect(selectResults(root(ready)).map(r => r.id)).toEqual(['b', 'a', 'c']);
    });

    it('FR-013: the results array keeps its reference while only the tail changes', () => {
        const before = selectResults(root(ready));
        const after = selectResults(root(reducer(ready, searchActions.loadMore())));
        expect(after).toBe(before);
    });

    it('FR-008: results are an empty array in every non-ready state', () => {
        for (const state of [
            initialSearchState,
            reduce(searchActions.inputTooShort({ phrase: 'm' })),
            reduce(searchActions.searchRequested({ phrase: 'moon' })),
            reduce(
                searchActions.searchRequested({ phrase: 'x' }),
                searchActions.batchLoaded({ batch: batch('x', 1, 0, []), fetchedAt: 0 }),
            ),
        ]) {
            expect(selectResults(root(state))).toEqual([]);
        }
    });

    it('FR-010: counts expose loaded rows and total matches, or null before a list exists', () => {
        expect(selectCounts(root(ready))).toEqual({ loaded: 3, total: 120 });
        expect(selectCounts(root(initialSearchState))).toBeNull();
    });

    it('FR-009: the load request carries what the load effect needs, or null when nothing can load', () => {
        expect(selectLoadRequest(root(ready))).toEqual({ phrase: 'moon', nextPage: 2, tail: 'idle' });
        expect(selectLoadRequest(root(reducer(ready, searchActions.loadMore())))).toEqual({
            phrase: 'moon',
            nextPage: 2,
            tail: 'loading',
        });
        expect(selectLoadRequest(root(initialSearchState))).toBeNull();
    });

    it('FR-021: the scroll index is 0 until a ready list saves one', () => {
        expect(selectScrollIndex(root(initialSearchState))).toBe(0);
        expect(selectScrollIndex(root(reducer(ready, searchActions.scrollIndexSaved({ index: 42 }))))).toBe(42);
    });

    it('FR-023: a result can be looked up by id for the viewer, null when unknown', () => {
        expect(selectResultById('a')(root(ready))).toMatchObject({ id: 'a', title: 'Title a' });
        expect(selectResultById('zzz')(root(ready))).toBeNull();
        expect(selectResultById('a')(root(initialSearchState))).toBeNull();
    });

    it('status, phrase, tail and error read straight from the union', () => {
        expect(selectStatus(root(ready))).toBe('ready');
        expect(selectPhrase(root(ready))).toBe('moon');
        expect(selectPhrase(root(initialSearchState))).toBe('');
        expect(selectTail(root(ready))).toEqual({ kind: 'idle' });
        expect(selectTail(root(initialSearchState))).toBeNull();

        const error = createAppError('network.offline', { status: 0 });
        const failed = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchFailed({ phrase: 'moon', page: 1, error }),
        );
        expect(selectError(root(failed))).toEqual(error);
        expect(selectError(root(ready))).toBeNull();
    });

    it('PWA FR-009: the saved time and saved thumbnails of a list shown offline', () => {
        const offline = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.savedBatchLoaded({ batch: batch('moon', 1, 120, ['a']), savedAt: 42 }),
            searchActions.savedThumbnailsResolved({ phrase: 'moon', sources: { u: 'blob:u' } }),
        );
        expect(selectSavedAt(root(offline))).toBe(42);
        expect(selectSavedThumbnails(root(offline))).toEqual({ u: 'blob:u' });
        expect(selectSavedAt(root(ready))).toBeNull();
        expect(selectSavedThumbnails(root(initialSearchState))).toEqual({});
    });

    it('PWA FR-009: the offline state keeps its phrase', () => {
        const offline = reduce(
            searchActions.searchRequested({ phrase: 'jupiter' }),
            searchActions.savedBatchMissing({ phrase: 'jupiter' }),
        );
        expect(selectStatus(root(offline))).toBe('offline');
        expect(selectPhrase(root(offline))).toBe('jupiter');
    });
});
