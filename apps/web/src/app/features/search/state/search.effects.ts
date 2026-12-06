import { LiveAnnouncer } from '@angular/cdk/a11y';
import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Action, Store } from '@ngrx/store';
import {
    catchError,
    forkJoin,
    debounce,
    debounceTime,
    defer,
    distinctUntilChanged,
    exhaustMap,
    filter,
    ignoreElements,
    map,
    merge,
    mergeMap,
    Observable,
    of,
    pairwise,
    switchMap,
    takeUntil,
    tap,
    timer,
} from 'rxjs';

import { OFFLINE_CONFIG, OfflineConfig } from '../../../core/config/offline-config.token';
import { SEARCH_CONFIG, SearchConfig } from '../../../core/config/search-config.token';
import { toAppError, withoutCause } from '../../../core/error/app-error';
import { NETWORK_ONLINE, NETWORK_ONLINE_NOW } from '../../../core/lifecycle/online.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { OfflineImages } from '../../../core/offline/offline-images';
import { OfflineStore } from '../../../core/offline/offline-store';
import { offlineKey } from '../../../core/offline/offline.models';
import { NasaImagesApi } from '../data/nasa-images.api';
import { isTooShort, normalisePhrase } from '../data/phrase';
import { SavedResults } from '../data/saved-results';

import { selectHistoryHydrated, selectStoredEntries } from './history.selectors';
import { searchActions } from './search.actions';
import { selectLoadRequest, selectPhrase, selectResults } from './search.selectors';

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
 * 2026-12-03). PWA FR-009, FR-010: while the device reports itself offline
 * the saved first batch is read instead, with no request; online, saved
 * results are never read.
 */
const loadFirstPage = createEffect(
    (
        actions$ = inject(Actions),
        api: NasaImagesApi = inject(NasaImagesApi),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        saved: SavedResults = inject(SavedResults),
    ) => {
        return actions$.pipe(
            ofType(searchActions.searchRequested),
            switchMap(({ phrase }) =>
                (isOnlineNow() ? fromNetwork(api, phrase) : fromSaved(saved, phrase)).pipe(
                    takeUntil(actions$.pipe(ofType(searchActions.inputCleared, searchActions.inputTooShort))),
                ),
            ),
        );
    },
    { functional: true },
);

function fromNetwork(api: NasaImagesApi, phrase: string): Observable<Action> {
    return api.search(phrase, 1).pipe(
        map(({ batch, fetchedAt }) => searchActions.batchLoaded({ batch, fetchedAt })),
        catchError((error: unknown) =>
            of(searchActions.batchFailed({ phrase, page: 1, error: withoutCause(toAppError(error)) })),
        ),
    );
}

function fromSaved(saved: SavedResults, phrase: string): Observable<Action> {
    return defer(() => saved.read(phrase)).pipe(
        map(found =>
            found
                ? searchActions.savedBatchLoaded({ batch: found.batch, savedAt: found.savedAt })
                : searchActions.savedBatchMissing({ phrase }),
        ),
    );
}

/** PWA FR-007: the first batch from the network is saved with its fetch time; the store logs a refusal (FR-027). */
const saveFirstBatch = createEffect(
    (actions$ = inject(Actions), saved: SavedResults = inject(SavedResults)) => {
        return actions$.pipe(
            ofType(searchActions.batchLoaded),
            filter(({ batch }) => batch.page === 1),
            mergeMap(({ batch, fetchedAt }) => defer(() => saved.save(batch, fetchedAt)).pipe(ignoreElements())),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * PWA FR-008: saved results are kept only for the history's most recently used phrases — at start
 * (so the 7-day expiry runs without a search) and whenever the history changes. Not before the
 * history is loaded: an empty list then would remove everything.
 */
const pruneSavedResults = createEffect(
    (
        store = inject(Store),
        saved: SavedResults = inject(SavedResults),
        config: OfflineConfig = inject(OFFLINE_CONFIG),
    ) => {
        return store.select(selectHistoryHydrated).pipe(
            filter(Boolean),
            switchMap(() => store.select(selectStoredEntries)),
            debounceTime(500),
            map(entries =>
                [...entries]
                    .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
                    .slice(0, config.resultsKept)
                    .map(entry => entry.phrase),
            ),
            distinctUntilChanged((a, b) => a.length === b.length && a.every((phrase, index) => phrase === b[index])),
            switchMap(phrases => defer(() => saved.keepOnly(phrases)).pipe(ignoreElements())),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * PWA FR-011 (changed 2026-12-05): a thumbnail is saved only once its row has been shown on screen
 * online, and only for a row of the first batch — the batch that is saved. Once per session; a
 * failed save may be tried again when the row is shown again.
 */
const saveThumbnail = createEffect(
    (
        actions$ = inject(Actions),
        store = inject(Store),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        images: OfflineImages = inject(OfflineImages),
        config: SearchConfig = inject(SEARCH_CONFIG),
        removed$: Observable<readonly string[]> = inject(OfflineStore).removed,
    ) => {
        // What this session saved, so a row shown again is not downloaded again. It holds no more than the
        // store does: a thumbnail the store drops (evicted, pruned, cleared) is forgotten here too.
        const saved = new Set<string>();
        const forgotten$ = removed$.pipe(
            tap(keys => {
                for (const key of keys) {
                    if (key.startsWith(THUMBNAIL_KEY_PREFIX)) saved.delete(key.slice(THUMBNAIL_KEY_PREFIX.length));
                }
            }),
            ignoreElements(),
        );
        const saves$ = actions$.pipe(
            ofType(searchActions.thumbnailShown),
            filter(({ url }) => !saved.has(url) && isOnlineNow()),
            concatLatestFrom(() => store.select(selectResults)),
            filter(([{ url }, results]) => results.slice(0, config.batchSize).some(row => row.thumbnailUrl === url)),
            mergeMap(([{ url }]) => {
                saved.add(url);
                return defer(() => images.save('thumbnail', offlineKey.thumbnail(url), url)).pipe(
                    tap(isSaved => {
                        if (!isSaved) saved.delete(url);
                    }),
                    ignoreElements(),
                );
            }),
        );
        return merge(forgotten$, saves$);
    },
    { functional: true, dispatch: false },
);

const THUMBNAIL_KEY_PREFIX = offlineKey.thumbnail('');

/** PWA FR-011: offline, the rows of a saved batch show their saved thumbnails (object URLs of this session). */
const resolveSavedThumbnails = createEffect(
    (actions$ = inject(Actions), images: OfflineImages = inject(OfflineImages)) => {
        return actions$.pipe(
            ofType(searchActions.savedBatchLoaded),
            switchMap(({ batch }) => {
                const urls = [
                    ...new Set(batch.results.flatMap(row => (row.thumbnailUrl === null ? [] : [row.thumbnailUrl]))),
                ];
                if (urls.length === 0) return of();
                return forkJoin(
                    urls.map(url =>
                        defer(() => images.source(offlineKey.thumbnail(url))).pipe(map(src => [url, src] as const)),
                    ),
                ).pipe(
                    map(pairs =>
                        searchActions.savedThumbnailsResolved({
                            phrase: batch.phrase,
                            sources: Object.fromEntries(
                                pairs.flatMap(([url, src]) => (src === null ? [] : [[url, src]])),
                            ),
                        }),
                    ),
                );
            }),
        );
    },
    { functional: true },
);

/** PWA FR-009, User Story 2 scenario 6: the device came back online — a saved list may scroll on. */
const connectionReturned = createEffect(
    (online$: Observable<boolean> = inject(NETWORK_ONLINE)) => {
        return online$.pipe(
            pairwise(),
            filter(([before, now]) => !before && now),
            map(() => searchActions.connectionReturned()),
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
    (
        actions$ = inject(Actions),
        store = inject(Store),
        api: NasaImagesApi = inject(NasaImagesApi),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
    ) => {
        return actions$.pipe(
            ofType(searchActions.loadMore, searchActions.retryTail),
            concatLatestFrom(() => store.select(selectLoadRequest)),
            map(([, request]): LoadRequest | null => (request?.tail === 'loading' ? request : null)),
            filter((request): request is LoadRequest => request !== null),
            exhaustMap(({ phrase, nextPage }) =>
                // PWA FR-009 (QA 2026-12-06 BUG 7): offline, a list from the network ends as a saved one does.
                !isOnlineNow()
                    ? of(searchActions.nextBatchNeedsConnection({ phrase }))
                    : api.search(phrase, nextPage).pipe(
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

export const searchEffects = {
    typeahead,
    loadFirstPage,
    saveFirstBatch,
    pruneSavedResults,
    connectionReturned,
    saveThumbnail,
    resolveSavedThumbnails,
    loadNextPage,
    retry,
    report,
    announce,
};
