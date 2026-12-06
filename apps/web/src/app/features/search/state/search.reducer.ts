import { createEntityAdapter, EntityState } from '@ngrx/entity';
import { Action, ActionReducer, createReducer, on } from '@ngrx/store';

import { DEFAULT_SEARCH_CONFIG, SearchConfig } from '../../../core/config/search-config.token';
import { AppError } from '../../../core/error/app-error';
import { SearchBatch, SearchResult } from '../data/search.models';

import { searchActions } from './search.actions';

export const SEARCH_FEATURE_KEY = 'search';

/** Insertion order is the source order (FR-008); `addMany` keeps a duplicate id once. */
export const searchAdapter = createEntityAdapter<SearchResult>({
    selectId: (result: SearchResult) => result.id,
    sortComparer: false,
});

/** What the end of a ready list is doing (plan § Data model). */
export type Tail =
    | { readonly kind: 'idle' }
    | { readonly kind: 'loading' }
    | { readonly kind: 'error'; readonly error: AppError }
    | { readonly kind: 'end' }
    | { readonly kind: 'capped'; readonly shown: number }
    /** PWA FR-009: offline, past the saved first batch. */
    | { readonly kind: 'needs-connection' };

export interface ReadySearchState {
    readonly status: 'ready';
    readonly phrase: string;
    /** Matches reported by the source, not rows loaded. */
    readonly total: number;
    readonly results: EntityState<SearchResult>;
    /** 1-based page of the next batch. */
    readonly nextPage: number;
    readonly tail: Tail;
    /** FR-021: where the user was when they left the page. */
    readonly scrollIndex: number;
    /** PWA FR-009: the fetch time of a list shown from saved results while offline; null for a network list. */
    readonly savedAt: number | null;
    /** PWA FR-011: saved thumbnails shown offline — asset URL → object URL of this session. */
    readonly savedThumbnails: Readonly<Record<string, string>>;
}

/** One discriminated union per async view (root CLAUDE.md → TypeScript). */
export type SearchState =
    | { readonly status: 'idle' }
    | { readonly status: 'too-short'; readonly phrase: string }
    | { readonly status: 'loading'; readonly phrase: string }
    | { readonly status: 'error'; readonly phrase: string; readonly error: AppError }
    | { readonly status: 'empty'; readonly phrase: string }
    /** PWA FR-009: offline, and the phrase has no saved results. */
    | { readonly status: 'offline'; readonly phrase: string }
    | ReadySearchState;

export const initialSearchState: SearchState = { status: 'idle' };

/**
 * A reducer cannot inject, so the two limits it needs arrive through this
 * factory (plan § Reducer rules); tests build one with tiny numbers.
 * `createFeature` is not used: it cannot type a union state.
 */
export function createSearchReducer(
    config: Pick<SearchConfig, 'batchSize' | 'browseCap'>,
): ActionReducer<SearchState, Action> {
    const tailFor = (state: ReadySearchState): Tail => {
        const loaded = state.results.ids.length;
        if (loaded >= state.total) return { kind: 'end' };
        if ((state.nextPage - 1) * config.batchSize >= config.browseCap) return { kind: 'capped', shown: loaded };
        return { kind: 'idle' };
    };

    /** Page 1 of a phrase, from the network (`savedAt` null) or from saved results. */
    const firstPage = (batch: SearchBatch, savedAt: number | null): SearchState => {
        if (batch.total === 0 || batch.results.length === 0) return { status: 'empty', phrase: batch.phrase };
        const ready: ReadySearchState = {
            status: 'ready',
            phrase: batch.phrase,
            total: batch.total,
            results: searchAdapter.setAll([...batch.results], searchAdapter.getInitialState()),
            nextPage: 2,
            tail: { kind: 'idle' },
            scrollIndex: 0,
            savedAt,
            savedThumbnails: {},
        };
        return { ...ready, tail: tailFor(ready) };
    };

    return createReducer<SearchState>(
        initialSearchState,
        on(searchActions.inputCleared, (): SearchState => ({ status: 'idle' })),
        on(searchActions.inputTooShort, (_, { phrase }): SearchState => ({ status: 'too-short', phrase })),
        on(searchActions.searchRequested, (_, { phrase }): SearchState => ({ status: 'loading', phrase })),

        on(searchActions.batchLoaded, (state, { batch }): SearchState => {
            // Second guard against stale answers (FR-005): the effect aborts, the reducer still checks.
            if (state.status === 'idle' || state.phrase !== batch.phrase) return state;

            if (state.status !== 'ready') {
                if (batch.page !== 1) return state;
                return firstPage(batch, null);
            }

            if (batch.page === 1) return state;
            const results = searchAdapter.addMany([...batch.results], state.results);
            const next: ReadySearchState = {
                ...state,
                results,
                // The latest count wins, but never below what is already on screen (QA re-test, 2026-12-03).
                total: Math.max(batch.total, results.ids.length),
                nextPage: batch.page + 1,
            };
            // A page with no rows while the total says more exist would loop forever — end instead (FR-010).
            return { ...next, tail: batch.results.length === 0 ? { kind: 'end' } : tailFor(next) };
        }),

        on(searchActions.batchFailed, (state, { phrase, page, error }): SearchState => {
            if (state.status === 'idle' || state.phrase !== phrase) return state;
            if (state.status !== 'ready' || page === 1) return { status: 'error', phrase, error };
            return { ...state, tail: { kind: 'error', error } };
        }),

        on(searchActions.savedBatchLoaded, (state, { batch, savedAt }): SearchState =>
            state.status === 'loading' && state.phrase === batch.phrase ? firstPage(batch, savedAt) : state,
        ),
        on(searchActions.savedBatchMissing, (state, { phrase }): SearchState =>
            state.status === 'loading' && state.phrase === phrase ? { status: 'offline', phrase } : state,
        ),
        on(searchActions.loadMore, (state): SearchState => {
            if (state.status !== 'ready' || state.tail.kind !== 'idle') return state;
            // PWA FR-009: a saved list is shown only offline; its next batch needs the network.
            return { ...state, tail: state.savedAt === null ? { kind: 'loading' } : { kind: 'needs-connection' } };
        }),
        on(searchActions.nextBatchNeedsConnection, (state, { phrase }): SearchState =>
            state.status === 'ready' && state.phrase === phrase && state.tail.kind === 'loading'
                ? { ...state, tail: { kind: 'needs-connection' } }
                : state,
        ),
        on(searchActions.connectionReturned, (state): SearchState => {
            if (state.status !== 'ready') return state;
            // Nothing is reloaded (User Story 2, scenario 6): the rows stay, the next batch comes from the network.
            const online: ReadySearchState = state.savedAt === null ? state : { ...state, savedAt: null };
            // QA 2026-12-06 BUG 7: a network list waiting for the connection scrolls on too, as does a batch
            // that failed for want of it.
            const isWaiting =
                state.tail.kind === 'needs-connection' ||
                (state.tail.kind === 'error' && state.tail.error.code === 'network.offline');
            return isWaiting ? { ...online, tail: tailFor(online) } : online;
        }),
        on(searchActions.savedThumbnailsResolved, (state, { phrase, sources }): SearchState =>
            state.status === 'ready' && state.phrase === phrase
                ? { ...state, savedThumbnails: { ...state.savedThumbnails, ...sources } }
                : state,
        ),
        on(searchActions.retryTail, (state): SearchState =>
            state.status === 'ready' && state.tail.kind === 'error' ? { ...state, tail: { kind: 'loading' } } : state,
        ),
        on(searchActions.scrollIndexSaved, (state, { index }): SearchState =>
            state.status === 'ready' ? { ...state, scrollIndex: index } : state,
        ),
    );
}

export const searchReducer = createSearchReducer(DEFAULT_SEARCH_CONFIG);
