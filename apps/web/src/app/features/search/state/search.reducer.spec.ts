import { Action } from '@ngrx/store';

import { AppError, createAppError } from '../../../core/error/app-error';
import { SearchBatch, SearchResult } from '../data/search.models';

import { searchActions } from './search.actions';
import { createSearchReducer, initialSearchState, SearchState } from './search.reducer';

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

const error: AppError = createAppError('network.unavailable', { status: 503 });

/** batchSize 2 and browseCap 4 keep the fixtures tiny. */
const reducer = createSearchReducer({ batchSize: 2, browseCap: 4 });

function reduce(...actions: Action[]): SearchState {
    return actions.reduce((state, action) => reducer(state, action), initialSearchState);
}

const ids = (state: SearchState): readonly string[] =>
    state.status === 'ready' ? (state.results.ids as string[]) : [];

describe('search reducer', () => {
    it('starts idle', () => {
        expect(reduce()).toEqual({ status: 'idle' });
    });

    it('FR-004: a phrase below the minimum length is remembered as too short, not searched', () => {
        expect(reduce(searchActions.inputTooShort({ phrase: 'm' }))).toEqual({ status: 'too-short', phrase: 'm' });
    });

    it('FR-005: a requested search is loading and drops the previous results', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 3, ['a', 'b']), fetchedAt: 0 }),
            searchActions.searchRequested({ phrase: 'mars' }),
        );
        expect(state).toEqual({ status: 'loading', phrase: 'mars' });
    });

    it('FR-006: clearing the input returns to idle from any state', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 3, ['a', 'b']), fetchedAt: 0 }),
            searchActions.inputCleared(),
        );
        expect(state).toEqual({ status: 'idle' });
    });

    it('FR-008: the first batch becomes a ready list in source order with the total and the next page', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['b', 'a']), fetchedAt: 0 }),
        );
        expect(state).toMatchObject({
            status: 'ready',
            phrase: 'moon',
            total: 10,
            nextPage: 2,
            tail: { kind: 'idle' },
            scrollIndex: 0,
        });
        expect(ids(state)).toEqual(['b', 'a']);
    });

    it('FR-020: a first batch with no matches is the empty state', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'xqzv' }),
            searchActions.batchLoaded({ batch: batch('xqzv', 1, 0, []), fetchedAt: 0 }),
        );
        expect(state).toEqual({ status: 'empty', phrase: 'xqzv' });
    });

    it('FR-005: a batch for a phrase that is no longer current is ignored', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'mars' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a']), fetchedAt: 0 }),
        );
        expect(state).toEqual({ status: 'loading', phrase: 'mars' });
    });

    it('FR-005: a batch arriving while idle is ignored', () => {
        expect(reduce(searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a']), fetchedAt: 0 }))).toEqual({
            status: 'idle',
        });
    });

    it('FR-008: later batches append in order and duplicate ids are kept once', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchLoaded({ batch: batch('moon', 2, 10, ['b', 'c']), fetchedAt: 0 }),
        );
        expect(ids(state)).toEqual(['a', 'b', 'c']);
        expect(state).toMatchObject({ nextPage: 3 });
    });

    it('FR-010: the tail is the end once every match is loaded', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 3, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchLoaded({ batch: batch('moon', 2, 3, ['c']), fetchedAt: 0 }),
        );
        expect(state).toMatchObject({ tail: { kind: 'end' } });
    });

    it('FR-010: a later batch replaces the total with the latest count', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchLoaded({ batch: batch('moon', 2, 9, ['c', 'd']), fetchedAt: 0 }),
        );
        expect(state).toMatchObject({ total: 9 });
    });

    it('FR-010: a source count below the rows already loaded is raised to the loaded rows (QA re-test)', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchLoaded({ batch: batch('moon', 2, 1, ['c', 'd']), fetchedAt: 0 }),
        );
        expect(state).toMatchObject({ total: 4, tail: { kind: 'end' } });
    });

    it('FR-011: the tail is capped when the next page would pass the browse cap', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 100, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchLoaded({ batch: batch('moon', 2, 100, ['c', 'd']), fetchedAt: 0 }),
        );
        expect(state).toMatchObject({ tail: { kind: 'capped', shown: 4 } });
    });

    it('FR-010: a batch with no rows while matches remain ends the list instead of looping', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchLoaded({ batch: batch('moon', 2, 10, []), fetchedAt: 0 }),
        );
        expect(state).toMatchObject({ tail: { kind: 'end' } });
    });

    it('FR-018: a failed first batch is the error state for that phrase', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchFailed({ phrase: 'moon', page: 1, error }),
        );
        expect(state).toEqual({ status: 'error', phrase: 'moon', error });
    });

    it('FR-019: a failed later batch keeps the rows and puts the error in the tail', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchFailed({ phrase: 'moon', page: 2, error }),
        );
        expect(ids(state)).toEqual(['a', 'b']);
        expect(state).toMatchObject({ status: 'ready', nextPage: 2, tail: { kind: 'error', error } });
    });

    it('FR-005: a failure for another phrase is ignored', () => {
        const state = reduce(
            searchActions.searchRequested({ phrase: 'mars' }),
            searchActions.batchFailed({ phrase: 'moon', page: 1, error }),
        );
        expect(state).toEqual({ status: 'loading', phrase: 'mars' });
    });

    it('FR-009: load more marks the tail as loading only when it is idle', () => {
        const ready = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
        );
        const loading = reducer(ready, searchActions.loadMore());
        expect(loading).toMatchObject({ tail: { kind: 'loading' } });
        expect(reducer(loading, searchActions.loadMore())).toBe(loading);

        const ended = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 2, ['a', 'b']), fetchedAt: 0 }),
        );
        expect(reducer(ended, searchActions.loadMore())).toBe(ended);
    });

    it('FR-019: retrying the tail turns a failed tail back into loading', () => {
        const failed = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            searchActions.loadMore(),
            searchActions.batchFailed({ phrase: 'moon', page: 2, error }),
        );
        expect(reducer(failed, searchActions.retryTail())).toMatchObject({ tail: { kind: 'loading' } });
    });

    it('FR-021: the scroll index is kept on a ready list and ignored otherwise', () => {
        const ready = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
        );
        expect(reducer(ready, searchActions.scrollIndexSaved({ index: 42 }))).toMatchObject({ scrollIndex: 42 });
        expect(reducer(initialSearchState, searchActions.scrollIndexSaved({ index: 42 }))).toEqual({ status: 'idle' });
    });

    it('does not react to actions meant for effects or other features', () => {
        const ready = reduce(
            searchActions.searchRequested({ phrase: 'moon' }),
            searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
        );
        for (const action of [
            searchActions.inputChanged({ raw: 'moon', immediate: false }),
            searchActions.retry(),
            searchActions.searchSucceeded({ phrase: 'moon', total: 10, at: 1 }),
            searchActions.searchEmpty({ phrase: 'moon', at: 1 }),
            searchActions.resultActivated({ id: 'a' }),
        ]) {
            expect(reducer(ready, action)).toBe(ready);
        }
    });

    describe('PWA: offline', () => {
        const SAVED_AT = Date.UTC(2026, 11, 5, 10, 0, 0);
        const offlineReady = (): SearchState =>
            reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.savedBatchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), savedAt: SAVED_AT }),
            );

        it('FR-009: saved results show as a ready list with the time they were saved', () => {
            expect(offlineReady()).toMatchObject({
                status: 'ready',
                phrase: 'moon',
                total: 10,
                nextPage: 2,
                tail: { kind: 'idle' },
                savedAt: SAVED_AT,
                savedThumbnails: {},
            });
            expect(ids(offlineReady())).toEqual(['a', 'b']);
        });

        it('FR-010: a batch from the network has no saved time', () => {
            const state = reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            );
            expect(state).toMatchObject({ savedAt: null, savedThumbnails: {} });
        });

        it('FR-009: a saved batch for a phrase the user has left is ignored', () => {
            const state = reduce(
                searchActions.searchRequested({ phrase: 'mars' }),
                searchActions.savedBatchLoaded({ batch: batch('moon', 1, 10, ['a']), savedAt: SAVED_AT }),
            );
            expect(state).toEqual({ status: 'loading', phrase: 'mars' });
        });

        it('FR-009: a phrase with no saved results gets the offline state naming it, not an error', () => {
            const state = reduce(
                searchActions.searchRequested({ phrase: 'jupiter' }),
                searchActions.savedBatchMissing({ phrase: 'jupiter' }),
            );
            expect(state).toEqual({ status: 'offline', phrase: 'jupiter' });
            expect(
                reduce(
                    searchActions.searchRequested({ phrase: 'moon' }),
                    searchActions.savedBatchMissing({ phrase: 'jupiter' }),
                ),
            ).toEqual({
                status: 'loading',
                phrase: 'moon',
            });
        });

        it('FR-009: scrolling past the saved batch ends the list with "needs a connection" instead of loading', () => {
            expect(reducer(offlineReady(), searchActions.loadMore())).toMatchObject({
                tail: { kind: 'needs-connection' },
            });
        });

        it('FR-009, User Story 2 scenario 6: when the connection returns, scrolling resumes and nothing is reloaded', () => {
            const waiting = reducer(offlineReady(), searchActions.loadMore());
            const back = reducer(waiting, searchActions.connectionReturned());
            expect(back).toMatchObject({ tail: { kind: 'idle' }, savedAt: null, nextPage: 2 });
            expect(ids(back)).toEqual(['a', 'b']);
            expect(reducer(back, searchActions.loadMore())).toMatchObject({ tail: { kind: 'loading' } });
        });

        it('FR-010: a returning connection leaves a network list alone', () => {
            const online = reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
            );
            expect(reducer(online, searchActions.connectionReturned())).toBe(online);
        });

        it('QA 2026-12-06 BUG 7: a network list whose next batch needs the connection ends with "needs a connection"; scrolling resumes when it returns', () => {
            const online = reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
                searchActions.loadMore(),
            );
            const waiting = reducer(online, searchActions.nextBatchNeedsConnection({ phrase: 'moon' }));
            expect(waiting).toMatchObject({ tail: { kind: 'needs-connection' } });
            expect(reducer(online, searchActions.nextBatchNeedsConnection({ phrase: 'mars' }))).toBe(online);
            const back = reducer(waiting, searchActions.connectionReturned());
            expect(back).toMatchObject({ tail: { kind: 'idle' }, savedAt: null, nextPage: 2 });
            expect(reducer(back, searchActions.loadMore())).toMatchObject({ tail: { kind: 'loading' } });
        });

        it('QA 2026-12-06 BUG 7: a batch that failed for want of a connection loads again by scrolling once it returns', () => {
            const failed = reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
                searchActions.loadMore(),
                searchActions.batchFailed({ phrase: 'moon', page: 2, error: createAppError('network.offline') }),
            );
            expect(reducer(failed, searchActions.connectionReturned())).toMatchObject({ tail: { kind: 'idle' } });
            const busy = reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.batchLoaded({ batch: batch('moon', 1, 10, ['a', 'b']), fetchedAt: 0 }),
                searchActions.loadMore(),
                searchActions.batchFailed({ phrase: 'moon', page: 2, error: createAppError('network.unavailable') }),
            );
            expect(reducer(busy, searchActions.connectionReturned())).toBe(busy);
        });

        it('FR-011: saved thumbnails of the shown rows are kept by asset URL', () => {
            const state = reducer(
                offlineReady(),
                searchActions.savedThumbnailsResolved({ phrase: 'moon', sources: { 'https://t/a': 'blob:a' } }),
            );
            const more = reducer(
                state,
                searchActions.savedThumbnailsResolved({ phrase: 'moon', sources: { 'https://t/b': 'blob:b' } }),
            );
            expect(more).toMatchObject({ savedThumbnails: { 'https://t/a': 'blob:a', 'https://t/b': 'blob:b' } });
            expect(reducer(more, searchActions.savedThumbnailsResolved({ phrase: 'mars', sources: { x: 'y' } }))).toBe(
                more,
            );
        });
    });
});
