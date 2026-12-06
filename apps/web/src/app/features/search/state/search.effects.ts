import { LiveAnnouncer } from '@angular/cdk/a11y';
import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Action, Store } from '@ngrx/store';
import {
    catchError,
    debounce,
    distinctUntilChanged,
    exhaustMap,
    filter,
    map,
    of,
    switchMap,
    takeUntil,
    tap,
    timer,
} from 'rxjs';

import { SEARCH_CONFIG, SearchConfig } from '../../../core/config/search-config.token';
import { toAppError, withoutCause } from '../../../core/error/app-error';
import { AppLogger } from '../../../core/logging/app-logger';
import { NasaImagesApi } from '../data/nasa-images.api';
import { isTooShort, normalisePhrase } from '../data/phrase';

import { searchActions } from './search.actions';
import { selectLoadRequest, selectPhrase } from './search.selectors';

/**
 * The typeahead pipeline (FR-001–FR-006): normalise, wait for the pause
 * (unless a suggestion was picked, or the field was cleared — clearing is
 * immediate, FR-006), ignore a phrase equal to the previous one, then
 * clear / too-short / request. `distinctUntilChanged` sits after the pause
 * so ' Moon ' typed after 'moon' never searches twice (FR-002).
 */
const typeahead = createEffect(
    (actions$ = inject(Actions), config: SearchConfig = inject(SEARCH_CONFIG)) => {
        return actions$.pipe(
            ofType(searchActions.inputChanged),
            map(({ raw, immediate }) => ({ phrase: normalisePhrase(raw, config.maxLength), immediate })),
            debounce(({ phrase, immediate }) => (immediate || phrase === '' ? of(0) : timer(config.pauseMs))),
            distinctUntilChanged((previous, current) => previous.phrase === current.phrase),
            map(({ phrase }): Action => {
                if (phrase === '') return searchActions.inputCleared();
                if (isTooShort(phrase, config.minLength)) return searchActions.inputTooShort({ phrase });
                return searchActions.searchRequested({ phrase });
            }),
        );
    },
    { functional: true },
);

/**
 * Page 1 of a new phrase. `switchMap` abandons the previous phrase's
 * request — with fetch, it is really aborted (FR-005) — and so do clearing
 * the field (FR-006) and shortening it below the minimum (QA re-test,
 * 2026-12-03).
 */
const loadFirstPage = createEffect(
    (actions$ = inject(Actions), api: NasaImagesApi = inject(NasaImagesApi)) => {
        return actions$.pipe(
            ofType(searchActions.searchRequested),
            switchMap(({ phrase }) =>
                api.search(phrase, 1).pipe(
                    map(({ batch, fetchedAt }) => searchActions.batchLoaded({ batch, fetchedAt })),
                    catchError((error: unknown) =>
                        of(searchActions.batchFailed({ phrase, page: 1, error: withoutCause(toAppError(error)) })),
                    ),
                    takeUntil(actions$.pipe(ofType(searchActions.inputCleared, searchActions.inputTooShort))),
                ),
            ),
        );
    },
    { functional: true },
);

interface LoadRequest {
    readonly phrase: string;
    readonly nextPage: number;
}

/**
 * The next batch (FR-009) and the tail retry (FR-019). The reducer has
 * already turned the tail to `loading` only when a load is allowed, so the
 * effect fetches exactly when it sees that; `exhaustMap` keeps one page in
 * flight and a new phrase abandons it.
 */
const loadNextPage = createEffect(
    (actions$ = inject(Actions), store = inject(Store), api: NasaImagesApi = inject(NasaImagesApi)) => {
        return actions$.pipe(
            ofType(searchActions.loadMore, searchActions.retryTail),
            concatLatestFrom(() => store.select(selectLoadRequest)),
            map(([, request]): LoadRequest | null => (request?.tail === 'loading' ? request : null)),
            filter((request): request is LoadRequest => request !== null),
            exhaustMap(({ phrase, nextPage }) =>
                api.search(phrase, nextPage).pipe(
                    map(({ batch, fetchedAt }) => searchActions.batchLoaded({ batch, fetchedAt })),
                    catchError((error: unknown) =>
                        of(
                            searchActions.batchFailed({
                                phrase,
                                page: nextPage,
                                error: withoutCause(toAppError(error)),
                            }),
                        ),
                    ),
                    takeUntil(
                        actions$.pipe(
                            ofType(
                                searchActions.searchRequested,
                                searchActions.inputCleared,
                                searchActions.inputTooShort,
                            ),
                        ),
                    ),
                ),
            ),
        );
    },
    { functional: true },
);

/** "Try again" on a failed first page re-requests the current phrase (FR-019). */
const retry = createEffect(
    (actions$ = inject(Actions), store = inject(Store)) => {
        return actions$.pipe(
            ofType(searchActions.retry),
            concatLatestFrom(() => store.select(selectPhrase)),
            filter(([, phrase]) => phrase !== ''),
            map(([, phrase]) => searchActions.searchRequested({ phrase })),
        );
    },
    { functional: true },
);

/** FR-007: the outcome of a search, for query history. Only page 1 counts; a late answer for an old phrase still counts — it did produce results. */
const report = createEffect(
    (actions$ = inject(Actions), now: () => number = Date.now) => {
        return actions$.pipe(
            ofType(searchActions.batchLoaded),
            filter(({ batch }) => batch.page === 1),
            map(({ batch }): Action =>
                batch.total > 0
                    ? searchActions.searchSucceeded({ phrase: batch.phrase, total: batch.total, at: now() })
                    : searchActions.searchEmpty({ phrase: batch.phrase, at: now() }),
            ),
        );
    },
    { functional: true },
);

type Announced = ReturnType<typeof searchActions.batchLoaded> | ReturnType<typeof searchActions.batchFailed>;

function announcementFor(action: Announced): string {
    if (action.type === searchActions.batchFailed.type) return `Search failed. ${action.error.message}`;
    const { batch } = action;
    return batch.total === 0
        ? `No results for "${batch.phrase}".`
        : `${batch.total.toLocaleString('en-US')} results for "${batch.phrase}".`;
}

/** FR-027: phrase, count and failure announced once per search, only for the phrase still in the field; later pages stay quiet. */
const announce = createEffect(
    (
        actions$ = inject(Actions),
        store = inject(Store),
        announcer: LiveAnnouncer = inject(LiveAnnouncer),
        logger: AppLogger = inject(AppLogger),
    ) => {
        return actions$.pipe(
            ofType(searchActions.batchLoaded, searchActions.batchFailed),
            filter((action: Announced) =>
                action.type === searchActions.batchLoaded.type ? action.batch.page === 1 : action.page === 1,
            ),
            concatLatestFrom(() => store.select(selectPhrase)),
            // A late answer for a phrase the user has left is not announced (QA re-test, 2026-12-03).
            filter(
                ([action, phrase]) =>
                    (action.type === searchActions.batchLoaded.type ? action.batch.phrase : action.phrase) === phrase,
            ),
            tap(([action]) => {
                announcer.announce(announcementFor(action)).catch((error: unknown) => {
                    logger.error('Announcement failed', { action: action.type, error });
                });
            }),
        );
    },
    { functional: true, dispatch: false },
);

export const searchEffects = { typeahead, loadFirstPage, loadNextPage, retry, report, announce };
