import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { inject, Type } from '@angular/core';
import type { MatDialogConfig } from '@angular/material/dialog';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Action, Store } from '@ngrx/store';
import {
    catchError,
    combineLatest,
    concat,
    debounce,
    debounceTime,
    EMPTY,
    defer,
    distinctUntilChanged,
    exhaustMap,
    filter,
    finalize,
    forkJoin,
    first,
    from,
    ignoreElements,
    map,
    merge,
    mergeMap,
    Observable,
    of,
    switchMap,
    take,
    tap,
    throwError,
    timeout,
    timer,
} from 'rxjs';

import { DeviceCopyGate } from '../../../core/auth/device-copy-gate';
import { ANNOTATED_IMAGES_CONFIG, AnnotatedImagesConfig } from '../../../core/config/annotated-images-config.token';
import { ANNOTATIONS_CONFIG, AnnotationsConfig } from '../../../core/config/annotations-config.token';
import { createAppError, toAppError, withoutCause } from '../../../core/error/app-error';
import { NETWORK_ONLINE, NETWORK_ONLINE_NOW } from '../../../core/lifecycle/online.token';
import { PAGE_LEAVE } from '../../../core/lifecycle/page-leave.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { OfflineImages } from '../../../core/offline/offline-images';
import { OfflineStore } from '../../../core/offline/offline-store';
import { offlineKey } from '../../../core/offline/offline.models';
import { LazyDialog } from '../../../shared';
import { NasaImagesApi, searchActions, SearchImage, SearchResult, selectResultById } from '../../search';
import { Lookup } from '../data/annotated-images.models';
import { AnnotatedImage } from '../data/annotation.models';
import { AnnotationsStorage } from '../data/annotations-storage';
import { knownTitle, toImageTitle } from '../data/image-title';

import { annotationsActions } from './annotations.actions';
import {
    selectAnnotatedImageItems,
    selectAnnotationsHydrated,
    selectGestureActive,
    selectImageEntities,
    selectImagesPanelOpen,
    selectLookups,
    selectStoredAnnotations,
} from './annotations.selectors';

/**
 * FR-016: the polygons are restored once, the moment the effects start —
 * before the viewer can open — as an explicit action. Deferred so storage
 * is read on subscription; registered with the search route, where
 * `rootEffectsInit` never arrives (the query-history lesson).
 */
const hydrate = createEffect(
    (storage: AnnotationsStorage = inject(AnnotationsStorage), gate: DeviceCopyGate = inject(DeviceCopyGate)) => {
        // Sync FR-017 (changed 2026-12-04): an account's copy is shown only once sync says it may be.
        return defer(() => gate.whenOpen()).pipe(map(() => annotationsActions.hydrated(storage.load())));
    },
    { functional: true },
);

/**
 * Another tab of the same profile changed the annotations: this one
 * re-hydrates, so moving between tabs never brings deleted polygons back
 * (beyond the plan, as query-history FR-025). Hydration is never written
 * back, so two tabs do not ping-pong. A gesture under way is never
 * interrupted (sync FR-010): the copy is read when it ends, the latest one.
 */
const sync = createEffect(
    (
        storage: AnnotationsStorage = inject(AnnotationsStorage),
        gestureActive$: Observable<boolean> = inject(Store).select(selectGestureActive),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
    ) => {
        return storage.changes().pipe(
            switchMap(() => gate.whenOpen().pipe(switchMap(() => gestureActive$.pipe(first(active => !active))))),
            map(() => annotationsActions.hydrated(storage.load())),
        );
    },
    { functional: true },
);

/**
 * FR-016: every finished gesture is written to the browser profile, a burst
 * once after the pause — or at once when the page is left, so a change right
 * before a reload or a tab close is kept.
 */
const persist = createEffect(
    (
        actions$ = inject(Actions),
        store = inject(Store),
        storage: AnnotationsStorage = inject(AnnotationsStorage),
        config: AnnotationsConfig = inject(ANNOTATIONS_CONFIG),
        leave$: Observable<void> = inject(PAGE_LEAVE),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
        logger: AppLogger = inject(AppLogger),
    ) => {
        // FR-016: polygons kept in memory only are said once per run of refusals, not once per write.
        let isSaved = true;
        return actions$.pipe(
            // Sync FR-017: before the copy is shown nothing is written over it.
            filter(() => gate.isOpen),
            ofType(
                annotationsActions.polygonAdded,
                annotationsActions.polygonMoved,
                annotationsActions.polygonRotated,
                annotationsActions.polygonRemoved,
                annotationsActions.imageCleared,
                annotationsActions.frameMeasured,
                annotationsActions.remoteApplied,
                annotationsActions.remoteHeld,
            ),
            debounce(() => merge(timer(config.persistDebounceMs), leave$)),
            // Sync FR-010 (changed 2026-12-04): records held back from this page's display are stored with it.
            concatLatestFrom(() => store.select(selectStoredAnnotations)),
            tap(([, snapshot]) => {
                const wasSaved = isSaved;
                isSaved = storage.save(snapshot);
                if (wasSaved && !isSaved) {
                    logger.warn('The polygons could not be saved in this browser; they are kept for this page only');
                }
            }),
        );
    },
    { functional: true, dispatch: false },
);

/** The editor is its own lazy chunk: canvas code never reaches the search page's bundle (plan § Summary). */
const loadEditor = (): Promise<Type<unknown>> =>
    import('../components/polygon-editor-dialog/polygon-editor-dialog.component').then(
        m => m.PolygonEditorDialogComponent,
    );

const prefersReducedMotion = (): boolean =>
    inject(DOCUMENT).defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Results come from the search feature's store; tests hand in their own lookup. */
const resultsIn =
    (store: Store) =>
    (id: string): Observable<SearchResult | null> =>
        store.select(selectResultById(id));

/**
 * What the viewer knows of an image before the picture arrives: its frame when the source gave dimensions,
 * and its title (sync FR-007).
 */
function imageOf(result: SearchResult): AnnotatedImage | { readonly id: string; readonly title?: string } {
    const { width, height } = result.image ?? {};
    const title = toImageTitle(result.title);
    const named = title === undefined ? {} : { title };
    return width && height
        ? { id: result.id, frameWidth: width, frameHeight: height, ...named }
        : { id: result.id, ...named };
}

/**
 * The viewer's dialog, the same from the results and from the images panel: as wide as the window allows
 * (the picture is capped by the height, QA BUG-4), focus back where it was on close (`restoreFocus`,
 * FR-004; annotated-images FR-015), and with reduced motion no animation in or out (plan § Styling).
 */
function editorConfig(
    result: SearchResult,
    reducedMotion: boolean,
    isFromPanel: boolean,
): MatDialogConfig<{ result: SearchResult; isFromPanel?: boolean }> {
    return {
        data: isFromPanel ? { result, isFromPanel } : { result },
        width: '96vw',
        maxWidth: '96vw',
        panelClass: 'app-polygon-editor',
        restoreFocus: true,
        autoFocus: 'first-tabbable',
        // Anchored to the top: a change of the toolbar's height never moves the picture.
        position: { top: '24px' },
        ...(reducedMotion ? { enterAnimationDuration: 0, exitAnimationDuration: 0 } : {}),
    };
}

/** What opening the editor needs besides the result and what to say once it is open. */
interface EditorOpening {
    readonly dialog: Pick<LazyDialog, 'open'>;
    readonly load: () => Promise<Type<unknown>> | Observable<Type<unknown>>;
    readonly reducedMotion: boolean;
    readonly logger: AppLogger;
    readonly announcer: Pick<LiveAnnouncer, 'announce'>;
    /** Annotated-images FR-012: chosen in the images panel. */
    readonly isFromPanel?: boolean;
}

/**
 * Opens the editor and says `opened`, then `viewerClosed` when it closes. The editor and Material's dialog
 * code load together on the first open (perf item 4). A chunk that will not load (a new deploy, offline)
 * or a dialog that throws must not end the effect: the choice is answered, logged, and the next one tries
 * again (review).
 */
function openEditor(result: SearchResult, opened: Action, opening: EditorOpening): Observable<Action> {
    const { dialog, load, reducedMotion, logger, announcer, isFromPanel = false } = opening;
    return defer(() => dialog.open(from(load()), editorConfig(result, reducedMotion, isFromPanel))).pipe(
        switchMap(ref =>
            concat(
                of(opened),
                // PWA FR-015: an update waiting for the viewer goes ahead once it closes.
                ref.afterClosed().pipe(map(() => annotationsActions.viewerClosed())),
            ),
        ),
        catchError((error: unknown) => {
            logger.warn('The image editor could not open', { id: result.id, error });
            announcer
                .announce('The image editor could not open. Try again.')
                .catch((announceError: unknown) => logger.warn('Announcement failed', { announceError }));
            return EMPTY;
        }),
    );
}

/** What opening the viewer needs: the result it shows and what `viewerOpened` says. */
interface ViewerRequest {
    readonly result: SearchResult;
    readonly opened: Action;
    readonly isFromPanel: boolean;
}

/**
 * Annotated-images FR-012: what the viewer gets for an image chosen in the panel — the library's item when
 * the lookup found it, else a stand-in from the stored image (no picture yet: `resolveViewerImage` looks
 * it up). A stand-in's blank title is no title (the viewer reads "Untitled image").
 */
function chosenResult(imageId: string, stored: AnnotatedImage | undefined, lookup: Lookup | undefined): SearchResult {
    if (lookup?.status === 'found') return lookup.result;
    return { id: imageId, title: stored?.title ?? '', dateCreated: '', center: null, thumbnailUrl: null, image: null };
}

/**
 * FR-001: an activated result opens the editor over the page. Annotated-images FR-012–FR-015: an image
 * chosen in the images panel opens the same viewer, with its stored frame, whether or not it is among the
 * results; it never goes through `resultActivated`, so no search starts and no phrase gains a use
 * (query-history FR-006). Both requests share one `exhaustMap`, so one viewer is open at a time whichever
 * asked first (review MEDIUM 4) — the next opens after it closes.
 */
const openViewer = createEffect(
    (
        actions$ = inject(Actions),
        dialog: Pick<LazyDialog, 'open'> = inject(LazyDialog),
        load: () => Promise<Type<unknown>> | Observable<Type<unknown>> = loadEditor,
        reducedMotion: boolean = prefersReducedMotion(),
        findResult: (id: string) => Observable<SearchResult | null> = resultsIn(inject<Store>(Store)),
        logger: AppLogger = inject(AppLogger),
        announcer: Pick<LiveAnnouncer, 'announce'> = inject(LiveAnnouncer),
        store: Store = inject<Store>(Store),
    ) => {
        const fromResults: Observable<ViewerRequest | null> = actions$.pipe(
            ofType(searchActions.resultActivated),
            concatLatestFrom(({ id }) => findResult(id).pipe(take(1))),
            map(([, result]) =>
                result === null
                    ? null
                    : {
                          result,
                          opened: annotationsActions.viewerOpened({ image: imageOf(result) }),
                          isFromPanel: false,
                      },
            ),
        );
        const fromPanel: Observable<ViewerRequest> = actions$.pipe(
            ofType(annotationsActions.annotatedImageChosen),
            concatLatestFrom(() => [store.select(selectImageEntities), store.select(selectLookups)]),
            map(([{ imageId }, images, lookups]) => {
                const stored = images[imageId];
                return {
                    result: chosenResult(imageId, stored, lookups[imageId]),
                    opened: annotationsActions.viewerOpened({ image: stored ?? { id: imageId }, isFromPanel: true }),
                    isFromPanel: true,
                };
            }),
        );
        return merge(fromResults, fromPanel).pipe(
            filter((request): request is ViewerRequest => request !== null),
            exhaustMap(({ result, opened, isFromPanel }) =>
                openEditor(result, opened, { dialog, load, reducedMotion, logger, announcer, isFromPanel }),
            ),
        );
    },
    { functional: true },
);

/** FR-027: every polygon of the image goes only after a yes — the dialog is the effect's business. */
const confirmClear = createEffect(
    (actions$ = inject(Actions), dialog: Pick<LazyDialog, 'confirm'> = inject(LazyDialog)) => {
        return actions$.pipe(
            ofType(annotationsActions.clearRequested),
            exhaustMap(({ imageId }) =>
                dialog
                    .confirm({
                        title: 'Remove every polygon?',
                        message: 'All polygons on this image are removed.',
                        confirmLabel: 'Remove all',
                    })
                    .pipe(
                        filter(confirmed => confirmed),
                        map(() => annotationsActions.imageCleared({ imageId })),
                    ),
            ),
        );
    },
    { functional: true },
);

/**
 * Annotated-images FR-012, FR-016: the network picture of a viewer opened from the panel — the found
 * lookup's, or the library is asked now (the panel keeps the answer too). No picture — the library no
 * longer has the image, or the lookup failed — leaves the viewer on its error with "Try again".
 */
function lookedUpPicture(
    imageId: string,
    lookup: Lookup | undefined,
    api: Pick<NasaImagesApi, 'lookup'>,
    withinMs: number,
): Observable<Action> {
    const resolved = (image: SearchImage | null | undefined): Action =>
        annotationsActions.viewerImageResolved({
            imageId,
            source: image ? { kind: 'network', image } : { kind: 'network' },
        });
    if (lookup?.status === 'found') return of(resolved(lookup.result.image));
    return concat(
        of(annotationsActions.imageLookupStarted({ imageId })),
        lookUp(api, imageId, withinMs).pipe(
            mergeMap(result => [annotationsActions.imageLookedUp({ imageId, result }), resolved(result?.image)]),
            catchError((error: unknown) =>
                of(
                    annotationsActions.imageLookupFailed({ imageId, error: withoutCause(toAppError(error)) }),
                    resolved(null),
                ),
            ),
        ),
    );
}

/**
 * PWA FR-006, FR-012: where the viewer's picture comes from. Online, the network as before — for a viewer
 * opened from the images panel, through the library lookup (annotated-images FR-012, FR-016); offline,
 * the saved copy, or "not available offline" (annotated-images FR-019 alike). "Try again" looks again —
 * offline without a request.
 */
const resolveViewerImage = createEffect(
    (
        actions$ = inject(Actions),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        images: OfflineImages = inject(OfflineImages),
        store: Store = inject<Store>(Store),
        api: Pick<NasaImagesApi, 'lookup'> = inject(NasaImagesApi),
        config: AnnotatedImagesConfig = inject(ANNOTATED_IMAGES_CONFIG),
    ) => {
        return defer(() => {
            /** The open viewer came from the panel: its "Try again" asks the library again. */
            let panelImageId: string | null = null;
            return merge(
                actions$.pipe(
                    ofType(annotationsActions.viewerOpened),
                    map(({ image, isFromPanel }) => {
                        panelImageId = isFromPanel === true ? image.id : null;
                        return image.id;
                    }),
                ),
                actions$.pipe(
                    ofType(annotationsActions.viewerRetried),
                    map(({ imageId }) => imageId),
                ),
            ).pipe(
                concatLatestFrom(() => store.select(selectLookups)),
                switchMap(([imageId, lookups]) => {
                    if (!isOnlineNow()) {
                        return defer(() => images.source(offlineKey.image(imageId))).pipe(
                            map(src =>
                                annotationsActions.viewerImageResolved({
                                    imageId,
                                    source: src === null ? { kind: 'unavailable' } : { kind: 'saved', src },
                                }),
                            ),
                        );
                    }
                    if (imageId === panelImageId) {
                        return lookedUpPicture(imageId, lookups[imageId], api, config.lookupTimeoutMs);
                    }
                    return of(annotationsActions.viewerImageResolved({ imageId, source: { kind: 'network' } }));
                }),
            );
        });
    },
    { functional: true },
);

/** PWA FR-011, FR-028: a picture loaded online is saved for offline use, marked when its image has polygons. */
const saveViewerImage = createEffect(
    (
        actions$ = inject(Actions),
        store = inject(Store),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        images: OfflineImages = inject(OfflineImages),
    ) => {
        return actions$.pipe(
            ofType(annotationsActions.imageLoaded),
            filter(() => isOnlineNow()),
            concatLatestFrom(() => store.select(selectStoredAnnotations)),
            mergeMap(([{ resultId, url }, stored]) => {
                const hasPolygons = stored.polygons.some(polygon => polygon.imageId === resultId);
                return defer(() => images.save('image', offlineKey.image(resultId), url, hasPolygons)).pipe(
                    ignoreElements(),
                );
            }),
        );
    },
    { functional: true, dispatch: false },
);

/** PWA FR-028: saved images whose Annotated Image has polygons are removed last — kept in step once restored. */
const markPolygons = createEffect(
    (store = inject(Store), offline: OfflineStore = inject(OfflineStore)) => {
        return store.select(selectAnnotationsHydrated).pipe(
            filter(Boolean),
            switchMap(() => store.select(selectStoredAnnotations)),
            map(({ polygons }) => [...new Set(polygons.map(polygon => polygon.imageId))].sort()),
            distinctUntilChanged((a, b) => a.length === b.length && a.every((id, index) => id === b[index])),
            switchMap(ids => defer(() => offline.setPolygons(ids)).pipe(ignoreElements())),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * Review MEDIUM 5: a lookup bounded in time — one that never answers fails as `network.unavailable`
 * (retryable), so its item is asked again the next time it is shown instead of loading for the session.
 */
function lookUp(
    api: Pick<NasaImagesApi, 'lookup'>,
    imageId: string,
    withinMs: number,
): Observable<SearchResult | null> {
    return api
        .lookup(imageId)
        .pipe(timeout({ first: withinMs, with: () => throwError(() => createAppError('network.unavailable')) }));
}

/** Annotated-images D3: an image is asked for once per session — again only after a failure. */
function needsLookup(lookup: Lookup | undefined): boolean {
    return lookup === undefined || lookup.status === 'failed';
}

/**
 * Annotated-images FR-010, D3: the library is asked about the panel's visible items only, once the list
 * rests (`lookupPauseMs`, SC-003) — never for an
 * item already looked up, loading, or queued — at most `lookupConcurrency` at once. An id whose turn comes
 * after it was scrolled away is dropped, so a fast scroll through 500 images asks for the ones it stops
 * on. Offline nothing is asked (FR-019, PWA FR-012).
 */
const lookUpVisible = createEffect(
    (
        actions$ = inject(Actions),
        store = inject(Store),
        api: Pick<NasaImagesApi, 'lookup'> = inject(NasaImagesApi),
        isOnlineNow: () => boolean = inject(NETWORK_ONLINE_NOW),
        config: AnnotatedImagesConfig = inject(ANNOTATED_IMAGES_CONFIG),
    ) => {
        return defer(() => {
            let visible: ReadonlySet<string> = new Set();
            const queued = new Set<string>();
            return actions$.pipe(
                ofType(annotationsActions.imagesVisible),
                // SC-003: nothing is asked while the list scrolls; the items it rests on are.
                debounceTime(config.lookupPauseMs),
                concatLatestFrom(() => store.select(selectLookups)),
                mergeMap(([{ ids }, lookups]) => {
                    visible = new Set(ids);
                    if (!isOnlineNow()) return EMPTY;
                    const fresh = ids.filter(id => !queued.has(id) && needsLookup(lookups[id]));
                    for (const id of fresh) queued.add(id);
                    return from(fresh);
                }),
                mergeMap(
                    imageId =>
                        defer(() => {
                            if (!visible.has(imageId) || !isOnlineNow()) return EMPTY;
                            return concat(
                                of(annotationsActions.imageLookupStarted({ imageId })),
                                lookUp(api, imageId, config.lookupTimeoutMs).pipe(
                                    map(result => annotationsActions.imageLookedUp({ imageId, result })),
                                    catchError((error: unknown) =>
                                        of(
                                            annotationsActions.imageLookupFailed({
                                                imageId,
                                                error: withoutCause(toAppError(error)),
                                            }),
                                        ),
                                    ),
                                ),
                            );
                        }).pipe(finalize(() => queued.delete(imageId))),
                    config.lookupConcurrency,
                ),
            );
        });
    },
    { functional: true },
);

/**
 * Annotated-images FR-008, D2: a title the library gave an untitled image is kept — through the title path
 * the viewer uses (`frameMeasured` with the stored frame), so the browser profile and the account get it
 * like any title (sync FR-007). A stored title is never replaced; the write cannot lose the user's work.
 */
const keepFetchedTitle = createEffect(
    (actions$ = inject(Actions), store = inject(Store)) => {
        return actions$.pipe(
            ofType(annotationsActions.imageLookedUp),
            concatLatestFrom(() => store.select(selectImageEntities)),
            mergeMap(([{ imageId, result }, images]) => {
                const known = images[imageId];
                const title = result === null ? undefined : toImageTitle(result.title);
                if (!known || knownTitle(known.title) !== undefined || title === undefined) return EMPTY;
                return of(
                    annotationsActions.frameMeasured({
                        imageId,
                        width: known.frameWidth,
                        height: known.frameHeight,
                        title,
                    }),
                );
            }),
        );
    },
    { functional: true },
);

/**
 * Annotated-images FR-019: offline, the panel marks the images whose larger image is not saved, and shows
 * the annotated images' thumbnails saved on the device (FR-007, QA 2026-12-07 BUG 1) — the placeholder
 * only for the others. Both are read when the panel opens offline or the connection drops while it is
 * open; online again, they go at once (as PWA FR-019, within 1 s).
 */
const markSavedOffline = createEffect(
    (
        panelOpen$: Observable<boolean> = inject(Store).select(selectImagesPanelOpen),
        online$: Observable<boolean> = inject(NETWORK_ONLINE),
        offline: Pick<OfflineStore, 'savedImageIds' | 'savedThumbnailUrls'> = inject(OfflineStore),
        images: Pick<OfflineImages, 'source'> = inject(OfflineImages),
        annotatedIds$: Observable<readonly string[]> = inject(Store)
            .select(selectAnnotatedImageItems)
            .pipe(map(items => items.map(item => item.id))),
    ) => {
        return combineLatest([panelOpen$, online$]).pipe(
            map(([open, online]): 'online' | 'offline-open' | 'offline-closed' =>
                online ? 'online' : open ? 'offline-open' : 'offline-closed',
            ),
            distinctUntilChanged(),
            switchMap(mode => {
                if (mode === 'online') return of(annotationsActions.savedOfflineKnown({ ids: null, thumbnails: {} }));
                if (mode === 'offline-closed') return EMPTY;
                return forkJoin([
                    defer(() => offline.savedImageIds()),
                    defer(() => offline.savedThumbnailUrls()),
                    annotatedIds$.pipe(take(1)),
                ]).pipe(
                    switchMap(([ids, thumbnailUrls, annotated]) => {
                        const wanted = annotated.flatMap(id => {
                            const url = thumbnailUrls[id];
                            return url === undefined ? [] : [[id, url] as const];
                        });
                        const sources =
                            wanted.length === 0
                                ? of([])
                                : forkJoin(
                                      wanted.map(([id, url]) =>
                                          defer(() => images.source(offlineKey.thumbnail(url))).pipe(
                                              map(src => [id, src] as const),
                                          ),
                                      ),
                                  );
                        return sources.pipe(
                            map(pairs =>
                                annotationsActions.savedOfflineKnown({
                                    ids,
                                    thumbnails: Object.fromEntries(
                                        pairs.flatMap(([id, src]) => (src === null ? [] : [[id, src]])),
                                    ),
                                }),
                            ),
                        );
                    }),
                );
            }),
        );
    },
    { functional: true },
);

export const annotationsEffects = {
    hydrate,
    sync,
    persist,
    openViewer,
    confirmClear,
    resolveViewerImage,
    saveViewerImage,
    markPolygons,
    lookUpVisible,
    keepFetchedTitle,
    markSavedOffline,
};
