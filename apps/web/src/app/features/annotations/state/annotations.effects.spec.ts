import { Component, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialogConfig, MatDialogRef } from '@angular/material/dialog';
import { Action, Store } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { isObservable, map, NEVER, Observable, of, shareReplay, throwError } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { DeviceCopyGate } from '../../../core/auth/device-copy-gate';
import { DEFAULT_ANNOTATED_IMAGES_CONFIG } from '../../../core/config/annotated-images-config.token';
import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { createAppError } from '../../../core/error/app-error';
import { AppLogger } from '../../../core/logging/app-logger';
import { OfflineImages } from '../../../core/offline/offline-images';
import { OfflineStore } from '../../../core/offline/offline-store';
import { LazyDialog } from '../../../shared';
import { searchActions, SearchImage, SearchResult } from '../../search';
import { AnnotatedImage, Polygon } from '../data/annotation.models';
import { AnnotationsSnapshot, AnnotationsStorage } from '../data/annotations-storage';

import { annotationsActions } from './annotations.actions';
import { annotationsEffects } from './annotations.effects';
import { annotationsReducer, initialAnnotationsState } from './annotations.reducer';
import {
    selectAnnotationsHydrated,
    selectImageEntities,
    selectLookups,
    selectPersistable,
    selectStoredAnnotations,
} from './annotations.selectors';

const IMAGE: AnnotatedImage = { id: 'PIA1', frameWidth: 400, frameHeight: 300 };
const POLYGON: Polygon = {
    id: 'p1',
    imageId: 'PIA1',
    vertices: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 5, y: 8 },
    ],
    rotation: 0,
    colorIndex: 0,
    order: 0,
    createdAt: 1,
    changedAt: 1,
};
const SNAPSHOT: AnnotationsSnapshot = { images: [IMAGE], polygons: [POLYGON] };

const result = (id: string, width: number | null, height: number | null): SearchResult => ({
    id,
    title: `Title ${id}`,
    dateCreated: '2020-01-01T00:00:00Z',
    center: null,
    thumbnailUrl: null,
    image: {
        url: `https://images-assets.nasa.gov/image/${id}/${id}~medium.jpg`,
        width,
        height,
        aspect: width && height ? width / height : null,
    },
});

const QUIET = { warn: () => undefined, error: () => undefined } as unknown as AppLogger;
const SILENT = { announce: (): Promise<void> => Promise.resolve() };

@Component({ template: '' })
class FakeEditorComponent {}

interface OpenCall {
    readonly component: unknown;
    readonly config: MatDialogConfig<{ result: SearchResult }>;
}

/** `LazyDialog.open`: the component may still be loading; the dialog opens once it is there. */
function fakeDialog(closed: () => Observable<unknown>): { dialog: Pick<LazyDialog, 'open'>; calls: OpenCall[] } {
    const calls: OpenCall[] = [];
    const open = <T, D, R>(
        component: Type<T> | Observable<Type<T>>,
        config: MatDialogConfig<D>,
    ): Observable<MatDialogRef<T, R>> =>
        (isObservable(component) ? component : of(component)).pipe(
            map(type => {
                calls.push({ component: type, config: config as MatDialogConfig<{ result: SearchResult }> });
                return { afterClosed: closed, beforeClosed: closed } as unknown as MatDialogRef<T, R>;
            }),
        );
    return { dialog: { open }, calls };
}

/** A device whose copy may be shown at once (sync FR-017's gate, open). */
const OPEN = new DeviceCopyGate();
/** A library that must not be asked (viewers opened from the results). */
const NO_LOOKUP = { lookup: (): Observable<SearchResult | null> => throwError(() => new Error('not expected')) };
const LOGGER = QUIET;

describe('annotations effects', () => {
    let scheduler: TestScheduler;
    let store: MockStore;

    beforeEach(() => {
        scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
        TestBed.configureTestingModule({ providers: [provideMockStore()] });
        store = TestBed.inject(MockStore);
    });

    // overrideSelector changes the global selector for good; other spec files share it (test isolation).
    afterEach(() => store.resetSelectors());

    it('FR-016: the polygons are restored the moment the effects start, once, and storage is read then', () => {
        const storage = { load: vi.fn(() => SNAPSHOT) } as unknown as AnnotationsStorage;
        const effect = annotationsEffects.hydrate(storage, OPEN);
        expect(storage.load).not.toHaveBeenCalled();
        scheduler.run(({ expectObservable }) => {
            expectObservable(effect).toBe('(h|)', { h: annotationsActions.hydrated(SNAPSHOT) });
        });
    });

    it("sync FR-017: an account's copy waits for sync to say it may be shown, and nothing is written over it meanwhile", () => {
        const storage = { load: vi.fn(() => SNAPSHOT), save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        const gate = new DeviceCopyGate();
        gate.hold();
        const seen = vi.fn();
        annotationsEffects.hydrate(storage, gate).subscribe(seen);
        store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('r', { r: annotationsActions.polygonRemoved({ id: 'p1' }) });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER, gate, LOGGER)
                .subscribe();
            flush();
        });
        expect(seen).not.toHaveBeenCalled();
        expect(storage.save).not.toHaveBeenCalled();
        gate.release();
        expect(seen).toHaveBeenCalledWith(annotationsActions.hydrated(SNAPSHOT));
    });

    it('FR-016 (sync web review, 2026-12-04): polygons the browser refuses to save are said once per run of refusals', () => {
        const results = [false, false, true, false];
        const storage = {
            load: vi.fn(() => SNAPSHOT),
            save: vi.fn(() => results.shift() ?? true),
        } as unknown as AnnotationsStorage;
        const warn = vi.fn();
        const logger = { warn, error: vi.fn() } as unknown as AppLogger;
        store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('r 1s r 1s r 1s r', { r: annotationsActions.polygonRemoved({ id: 'p1' }) });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER, OPEN, logger)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(4);
        expect(warn).toHaveBeenCalledTimes(2);
        expect(warn).toHaveBeenCalledWith(
            'The polygons could not be saved in this browser; they are kept for this page only',
        );
    });

    it('FR-016: a change another tab made re-hydrates this one', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const storage = {
                load: vi.fn(() => SNAPSHOT),
                changes: () => hot<void>('--c', { c: undefined }),
            } as unknown as AnnotationsStorage;
            expectObservable(annotationsEffects.sync(storage, of(false), OPEN)).toBe('--h', {
                h: annotationsActions.hydrated(SNAPSHOT),
            });
        });
    });

    it("sync FR-010: another tab's change waits for the gesture to end, then the latest copy is read", () => {
        scheduler.run(({ hot, expectObservable }) => {
            const storage = {
                load: vi.fn(() => SNAPSHOT),
                changes: () => hot<void>('--c-c', { c: undefined }),
            } as unknown as AnnotationsStorage;
            // A store selector replays its current value to every subscriber.
            const gesture$ = hot('t-----f', { t: true, f: false }).pipe(shareReplay(1));
            gesture$.subscribe();
            expectObservable(annotationsEffects.sync(storage, gesture$, OPEN)).toBe('------h', {
                h: annotationsActions.hydrated(SNAPSHOT),
            });
        });
    });

    it('sync FR-009: records applied from the account are written to the browser profile; the gate is not', () => {
        store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('g-r', {
                g: annotationsActions.gestureChanged({ active: true }),
                r: annotationsActions.remoteApplied({ images: [IMAGE], polygons: [POLYGON], removedPolygonIds: [] }),
            });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
    });

    it('sync FR-010 (changed 2026-12-04): records held back from the display during a gesture are written at once', () => {
        store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('g-h', {
                g: annotationsActions.gestureChanged({ active: true }),
                h: annotationsActions.remoteHeld({ images: [IMAGE], polygons: [POLYGON], removedPolygonIds: [] }),
            });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledExactlyOnceWith(SNAPSHOT);
    });

    it('FR-016: a burst of finished gestures is written once, after the pause, with everything there is', () => {
        store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('a 10ms b 10ms c', {
                a: annotationsActions.polygonMoved({ id: 'p1', vertices: POLYGON.vertices, at: 2 }),
                b: annotationsActions.polygonRotated({ id: 'p1', rotation: 0.3, at: 3 }),
                c: annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300 }),
            });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
        expect(storage.save).toHaveBeenCalledWith(SNAPSHOT);
    });

    it('FR-016: a change waiting for the pause is written at once when the page is left', () => {
        store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('a', { a: annotationsActions.polygonRemoved({ id: 'p1' }) });
            const leave$ = hot<void>('30ms l', { l: undefined });
            expectObservable(
                annotationsEffects.persist(
                    actions$,
                    store as Store,
                    storage,
                    DEFAULT_ANNOTATIONS_CONFIG,
                    leave$,
                    OPEN,
                    LOGGER,
                ),
            ).toBe('30ms x', { x: [annotationsActions.polygonRemoved({ id: 'p1' }), SNAPSHOT] });
        });
    });

    it('FR-016: hydration and opening the viewer alone are not written back', () => {
        store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('h-o', {
                h: annotationsActions.hydrated(SNAPSHOT),
                o: annotationsActions.viewerOpened({ image: { id: 'PIA2', title: 'Title PIA2' } }),
            });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER, OPEN, LOGGER)
                .subscribe();
            flush();
        });
        expect(storage.save).not.toHaveBeenCalled();
    });

    it('FR-001, FR-002: activating a result opens the editor over the page, with its title and known proportions', () => {
        const moon = result('PIA1', 640, 480);
        const find = (id: string): Observable<SearchResult | null> => of(id === 'PIA1' ? moon : null);
        const { dialog, calls } = fakeDialog(() => NEVER);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('-a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            expectObservable(
                annotationsEffects.openViewer(
                    actions$,
                    dialog,
                    () => of(FakeEditorComponent),
                    false,
                    find,
                    QUIET,
                    SILENT,
                    store as Store,
                ),
            ).toBe('-v', {
                v: annotationsActions.viewerOpened({
                    image: { id: 'PIA1', frameWidth: 640, frameHeight: 480, title: 'Title PIA1' },
                }),
            });
        });
        expect(calls).toHaveLength(1);
        expect(calls[0]?.component).toBe(FakeEditorComponent);
        expect(calls[0]?.config).toMatchObject({
            data: { result: moon },
            panelClass: 'app-polygon-editor',
            restoreFocus: true,
            autoFocus: 'first-tabbable',
            // Anchored to the top: a change of the toolbar's height never moves the picture (e2e finding).
            position: { top: '24px' },
        });
        expect(calls[0]?.config.enterAnimationDuration).toBeUndefined();
    });

    it('FR-001: one viewer at a time — an activation while it is open is ignored, the next one after it closes opens', () => {
        const find = (): Observable<SearchResult | null> => of(result('PIA1', 640, 480));
        scheduler.run(({ hot, cold, expectObservable }) => {
            const { dialog, calls } = fakeDialog(() => cold('---c|', { c: undefined }));
            const actions$ = hot('-a-a---a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            const opened = annotationsActions.viewerOpened({
                image: { id: 'PIA1', frameWidth: 640, frameHeight: 480, title: 'Title PIA1' },
            });
            expectObservable(
                annotationsEffects.openViewer(
                    actions$,
                    dialog,
                    () => of(FakeEditorComponent),
                    false,
                    find,
                    QUIET,
                    SILENT,
                    store as Store,
                ),
            ).toBe('-v--c--v--c', { v: opened, c: annotationsActions.viewerClosed() });
            scheduler.flush();
            expect(calls).toHaveLength(2);
        });
    });

    it('QA 2026-12-06 SPEC-GAP: the viewer says when it closes — an update waits for that (PWA FR-015)', () => {
        const find = (): Observable<SearchResult | null> => of(result('PIA1', 640, 480));
        scheduler.run(({ hot, cold, expectObservable }) => {
            const { dialog } = fakeDialog(() => cold('---c|', { c: undefined }));
            const actions$ = hot('-a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            expectObservable(
                annotationsEffects.openViewer(
                    actions$,
                    dialog,
                    () => of(FakeEditorComponent),
                    false,
                    find,
                    QUIET,
                    SILENT,
                    store as Store,
                ),
            ).toBe('-v--c', {
                v: annotationsActions.viewerOpened({
                    image: { id: 'PIA1', frameWidth: 640, frameHeight: 480, title: 'Title PIA1' },
                }),
                c: annotationsActions.viewerClosed(),
            });
        });
    });

    it('FR-002: without known proportions the frame waits for the picture; an unknown result opens nothing', () => {
        const find = (id: string): Observable<SearchResult | null> =>
            of(id === 'PIA2' ? result('PIA2', null, null) : null);
        const { dialog, calls } = fakeDialog(() => NEVER);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('-g-a', {
                g: searchActions.resultActivated({ id: 'gone' }),
                a: searchActions.resultActivated({ id: 'PIA2' }),
            });
            expectObservable(
                annotationsEffects.openViewer(
                    actions$,
                    dialog,
                    () => of(FakeEditorComponent),
                    false,
                    find,
                    QUIET,
                    SILENT,
                    store as Store,
                ),
            ).toBe('---v', { v: annotationsActions.viewerOpened({ image: { id: 'PIA2', title: 'Title PIA2' } }) });
        });
        expect(calls).toHaveLength(1);
    });

    it('plan § Styling: with reduced motion the editor opens and closes without animation', () => {
        const find = (): Observable<SearchResult | null> => of(result('PIA1', 640, 480));
        const { dialog, calls } = fakeDialog(() => NEVER);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('-a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            expectObservable(
                annotationsEffects.openViewer(
                    actions$,
                    dialog,
                    () => of(FakeEditorComponent),
                    true,
                    find,
                    QUIET,
                    SILENT,
                    store as Store,
                ),
            ).toBe('-v', {
                v: annotationsActions.viewerOpened({
                    image: { id: 'PIA1', frameWidth: 640, frameHeight: 480, title: 'Title PIA1' },
                }),
            });
        });
        expect(calls[0]?.config).toMatchObject({ enterAnimationDuration: 0, exitAnimationDuration: 0 });
    });

    it('FR-027: removing every polygon of an image asks first and goes ahead only after a yes', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const yes = { confirm: () => of(true) };
            const no = { confirm: () => of(false) };
            const actions$ = hot('-r', { r: annotationsActions.clearRequested({ imageId: 'PIA1' }) });
            expectObservable(annotationsEffects.confirmClear(actions$, yes)).toBe('-c', {
                c: annotationsActions.imageCleared({ imageId: 'PIA1' }),
            });
            expectObservable(annotationsEffects.confirmClear(actions$, no)).toBe('');
        });
    });

    it('FR-001 (review): an editor that cannot open is logged and announced, and the next activation still opens it', () => {
        const find = (): Observable<SearchResult | null> => of(result('PIA1', 640, 480));
        const logger = { warn: vi.fn(), error: vi.fn() } as unknown as AppLogger;
        const announce = vi.fn((): Promise<void> => Promise.resolve());
        let attempts = 0;
        const load = (): Observable<typeof FakeEditorComponent> =>
            attempts++ === 0 ? throwError(() => new Error('ChunkLoadError')) : of(FakeEditorComponent);
        const { dialog, calls } = fakeDialog(() => NEVER);
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('-a-a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            expectObservable(
                annotationsEffects.openViewer(
                    actions$,
                    dialog,
                    load,
                    false,
                    find,
                    logger,
                    { announce },
                    store as Store,
                ),
            ).toBe('---v', {
                v: annotationsActions.viewerOpened({
                    image: { id: 'PIA1', frameWidth: 640, frameHeight: 480, title: 'Title PIA1' },
                }),
            });
        });
        expect(calls).toHaveLength(1);
        expect(logger.warn).toHaveBeenCalledWith(
            expect.stringMatching(/editor/i),
            expect.objectContaining({ id: 'PIA1' }),
        );
        expect(announce).toHaveBeenCalledWith(expect.stringMatching(/could not open/i));
    });

    it('FR-001 (review): a dialog that throws on opening does not end the effect either', () => {
        const find = (): Observable<SearchResult | null> => of(result('PIA1', 640, 480));
        const logger = { warn: vi.fn(), error: vi.fn() } as unknown as AppLogger;
        const throwing: Pick<LazyDialog, 'open'> = {
            open: () => {
                throw new Error('no overlay container');
            },
        };
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('-a-a', { a: searchActions.resultActivated({ id: 'PIA1' }) });
            expectObservable(
                annotationsEffects.openViewer(
                    actions$,
                    throwing,
                    () => of(FakeEditorComponent),
                    false,
                    find,
                    logger,
                    { announce: () => Promise.resolve() },
                    store as Store,
                ),
            ).toBe('');
        });
        expect(logger.warn).toHaveBeenCalledTimes(2);
    });

    describe('PWA: the viewer offline', () => {
        const ONLINE = (): boolean => true;
        const OFFLINE = (): boolean => false;

        // A block: a function returned from beforeEach would be run as a teardown (it is the selector).
        beforeEach(() => {
            store.overrideSelector(selectLookups, {});
        });

        it("FR-006, FR-010: online, the viewer's picture comes from the network, and nothing saved is read", () => {
            scheduler.run(({ hot, expectObservable }) => {
                const images = { source: vi.fn() } as unknown as OfflineImages;
                const actions$ = hot('o', { o: annotationsActions.viewerOpened({ image: IMAGE }) });
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        actions$,
                        ONLINE,
                        images,
                        store as Store,
                        NO_LOOKUP,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('r', {
                    r: annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'network' } }),
                });
                scheduler.flush();
                expect(images.source).not.toHaveBeenCalled();
            });
        });

        it('FR-006: offline, a saved picture is shown from its object URL', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const images = { source: vi.fn(() => cold('-s|', { s: 'blob:1' })) } as unknown as OfflineImages;
                const actions$ = hot('o', { o: annotationsActions.viewerOpened({ image: IMAGE }) });
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        actions$,
                        OFFLINE,
                        images,
                        store as Store,
                        NO_LOOKUP,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('-r', {
                    r: annotationsActions.viewerImageResolved({
                        imageId: 'PIA1',
                        source: { kind: 'saved', src: 'blob:1' },
                    }),
                });
                scheduler.flush();
                expect(images.source).toHaveBeenCalledWith('image:PIA1');
            });
        });

        it('FR-012, User Story 2 scenario 5: offline, an unsaved picture is unavailable, and "Try again" looks again without a request', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const images = { source: vi.fn(() => cold('-n|', { n: null })) } as unknown as OfflineImages;
                const actions$ = hot('o--t', {
                    o: annotationsActions.viewerOpened({ image: { id: 'PIA9' } }),
                    t: annotationsActions.viewerRetried({ imageId: 'PIA9' }),
                });
                const unavailable = annotationsActions.viewerImageResolved({
                    imageId: 'PIA9',
                    source: { kind: 'unavailable' },
                });
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        actions$,
                        OFFLINE,
                        images,
                        store as Store,
                        NO_LOOKUP,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('-u--u', {
                    u: unavailable,
                });
            });
        });

        it('FR-011, FR-028: a picture loaded online is saved, marked when its image has polygons', () => {
            store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
            scheduler.run(({ hot, expectObservable }) => {
                const images = { save: vi.fn(() => Promise.resolve(true)) } as unknown as OfflineImages;
                const actions$ = hot('ab', {
                    a: annotationsActions.imageLoaded({
                        resultId: 'PIA1',
                        url: 'https://images-assets.nasa.gov/image/PIA1/PIA1~medium.jpg',
                    }),
                    b: annotationsActions.imageLoaded({
                        resultId: 'PIA2',
                        url: 'https://images-assets.nasa.gov/image/PIA2/PIA2~medium.jpg',
                    }),
                });
                expectObservable(annotationsEffects.saveViewerImage(actions$, store as Store, ONLINE, images)).toBe('');
                scheduler.flush();
                expect(images.save).toHaveBeenCalledWith(
                    'image',
                    'image:PIA1',
                    'https://images-assets.nasa.gov/image/PIA1/PIA1~medium.jpg',
                    true,
                );
                expect(images.save).toHaveBeenCalledWith(
                    'image',
                    'image:PIA2',
                    'https://images-assets.nasa.gov/image/PIA2/PIA2~medium.jpg',
                    false,
                );
            });
        });

        it('FR-011: a picture loaded offline is not saved again', () => {
            store.overrideSelector(selectStoredAnnotations, SNAPSHOT);
            scheduler.run(({ hot, expectObservable }) => {
                const images = { save: vi.fn() } as unknown as OfflineImages;
                const actions$ = hot('a', { a: annotationsActions.imageLoaded({ resultId: 'PIA1', url: 'u' }) });
                expectObservable(annotationsEffects.saveViewerImage(actions$, store as Store, OFFLINE, images)).toBe(
                    '',
                );
                scheduler.flush();
                expect(images.save).not.toHaveBeenCalled();
            });
        });

        it('FR-028: the saved images with polygons follow the annotations, once they are restored', () => {
            store.overrideSelector(selectAnnotationsHydrated, true);
            store.overrideSelector(selectStoredAnnotations, {
                images: [IMAGE],
                polygons: [POLYGON, { ...POLYGON, id: 'p2' }, { ...POLYGON, id: 'p3', imageId: 'PIA3' }],
            });
            scheduler.run(({ expectObservable }) => {
                const offline = { setPolygons: vi.fn(() => Promise.resolve(true)) } as unknown as OfflineStore;
                expectObservable(annotationsEffects.markPolygons(store as Store, offline)).toBe('');
                scheduler.flush();
                expect(offline.setPolygons).toHaveBeenCalledTimes(1);
                expect(offline.setPolygons).toHaveBeenCalledWith(['PIA1', 'PIA3']);
            });
        });

        it('FR-028: nothing is marked before the annotations are restored', () => {
            store.overrideSelector(selectAnnotationsHydrated, false);
            store.overrideSelector(selectStoredAnnotations, { images: [], polygons: [] });
            scheduler.run(({ expectObservable }) => {
                const offline = { setPolygons: vi.fn() } as unknown as OfflineStore;
                expectObservable(annotationsEffects.markPolygons(store as Store, offline)).toBe('');
                scheduler.flush();
                expect(offline.setPolygons).not.toHaveBeenCalled();
            });
        });
    });
    describe('annotated-images: lookups of the visible items (D1, D3)', () => {
        const ONLINE = (): boolean => true;
        const OFFLINE = (): boolean => false;
        const CONFIG = { ...DEFAULT_ANNOTATED_IMAGES_CONFIG, lookupConcurrency: 2, lookupPauseMs: 0 };
        const found = (id: string): SearchResult => ({ ...result(id, 400, 300), thumbnailUrl: `thumb-${id}` });
        const visible = (...ids: string[]): Action => annotationsActions.imagesVisible({ ids });

        /** Each action the effect emits as `<frame> <what> <id>`, read off the test scheduler's clock. */
        function timeline(effect$: Observable<Action>): string[] {
            const seen: string[] = [];
            effect$.subscribe(action => {
                const id = 'imageId' in action ? String(action.imageId) : '';
                seen.push(`${scheduler.now()} ${action.type.replace('[Annotations] ', '')} ${id}`);
            });
            return seen;
        }

        it('FR-010, D3: only the visible items are looked up, at most the configured number at once', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, cold, flush }) => {
                const api = { lookup: vi.fn((id: string) => cold('--f|', { f: found(id) })) };
                const seen = timeline(
                    annotationsEffects.lookUpVisible(
                        hot('v', { v: visible('A', 'B', 'C') }),
                        store as Store,
                        api,
                        ONLINE,
                        CONFIG,
                    ),
                );
                flush();
                expect(seen).toEqual([
                    '0 Image Lookup Started A',
                    '0 Image Lookup Started B',
                    '2 Image Looked Up A',
                    '2 Image Looked Up B',
                    '3 Image Lookup Started C',
                    '5 Image Looked Up C',
                ]);
            });
        });

        it('D3: an id looked up, found or missing, or still loading, is not asked for again this session', () => {
            store.overrideSelector(selectLookups, {
                A: { status: 'found', result: found('A') },
                B: { status: 'missing' },
                C: { status: 'loading' },
            });
            scheduler.run(({ hot, flush }) => {
                const api = { lookup: vi.fn() };
                const seen = timeline(
                    annotationsEffects.lookUpVisible(
                        hot('v', { v: visible('A', 'B', 'C') }),
                        store as Store,
                        api,
                        ONLINE,
                        CONFIG,
                    ),
                );
                flush();
                expect(seen).toEqual([]);
                expect(api.lookup).not.toHaveBeenCalled();
            });
        });

        it('D3: a failed lookup is tried again the next time the item is shown', () => {
            store.overrideSelector(selectLookups, {
                A: { status: 'failed', error: createAppError('network.unavailable', { status: 503 }) },
            });
            scheduler.run(({ hot, cold, flush }) => {
                const api = { lookup: vi.fn((id: string) => cold('f|', { f: found(id) })) };
                const seen = timeline(
                    annotationsEffects.lookUpVisible(
                        hot('v', { v: visible('A') }),
                        store as Store,
                        api,
                        ONLINE,
                        CONFIG,
                    ),
                );
                flush();
                expect(seen).toEqual(['0 Image Lookup Started A', '0 Image Looked Up A']);
            });
        });

        it('FR-007: what the library answered goes into the action, null when it has no such image', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = { lookup: vi.fn((id: string) => cold('f|', { f: id === 'A' ? found(id) : null })) };
                expectObservable(
                    annotationsEffects.lookUpVisible(
                        hot('v', { v: visible('A', 'B') }),
                        store as Store,
                        api,
                        ONLINE,
                        CONFIG,
                    ),
                ).toBe('(stfm)', {
                    s: annotationsActions.imageLookupStarted({ imageId: 'A' }),
                    f: annotationsActions.imageLookedUp({ imageId: 'A', result: found('A') }),
                    t: annotationsActions.imageLookupStarted({ imageId: 'B' }),
                    m: annotationsActions.imageLookedUp({ imageId: 'B', result: null }),
                });
            });
        });

        it('FR-016: a lookup that fails is reported as failed, without its cause, and the effect goes on', () => {
            store.overrideSelector(selectLookups, {});
            const error = createAppError('network.unavailable', { status: 503, cause: new Error('boom') });
            const { cause: _cause, ...serialisable } = error;
            scheduler.run(({ hot, cold, flush }) => {
                const api = {
                    lookup: vi.fn((id: string) =>
                        id === 'A' ? cold<SearchResult>('#', undefined, error) : cold('f|', { f: found(id) }),
                    ),
                };
                const actions: Action[] = [];
                annotationsEffects
                    .lookUpVisible(
                        hot('a-b', { a: visible('A'), b: visible('B') }),
                        store as Store,
                        api,
                        ONLINE,
                        CONFIG,
                    )
                    .subscribe(action => actions.push(action));
                flush();
                expect(actions).toContainEqual(
                    annotationsActions.imageLookupFailed({ imageId: 'A', error: serialisable }),
                );
                expect(actions).toContainEqual(annotationsActions.imageLookedUp({ imageId: 'B', result: found('B') }));
            });
        });

        it('FR-010: an id queued but scrolled away before its turn is not asked for; queued twice, it is asked once', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, cold, flush }) => {
                const api = { lookup: vi.fn((id: string) => cold('---f|', { f: found(id) })) };
                const one = { ...CONFIG, lookupConcurrency: 1 };
                const actions$ = hot('a-b', { a: visible('A', 'B', 'C'), b: visible('A', 'C') });
                const seen = timeline(annotationsEffects.lookUpVisible(actions$, store as Store, api, ONLINE, one));
                flush();
                expect(seen).toEqual([
                    '0 Image Lookup Started A',
                    '3 Image Looked Up A',
                    '4 Image Lookup Started C',
                    '7 Image Looked Up C',
                ]);
                expect(api.lookup.mock.calls.map(([id]) => id)).toEqual(['A', 'C']);
            });
        });

        it('SC-003: while the list scrolls nothing is asked; the items it rests on are, once', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, cold, flush }) => {
                const api = { lookup: vi.fn((id: string) => cold('f|', { f: found(id) })) };
                const resting = { ...CONFIG, lookupPauseMs: 5 };
                const actions$ = hot('abc', { a: visible('A'), b: visible('B'), c: visible('C') });
                const seen = timeline(annotationsEffects.lookUpVisible(actions$, store as Store, api, ONLINE, resting));
                flush();
                expect(seen).toEqual(['7 Image Lookup Started C', '7 Image Looked Up C']);
            });
        });

        it('review MEDIUM 5: a lookup that never answers fails as retryable after the configured time', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, expectObservable }) => {
                const api = { lookup: vi.fn(() => NEVER) };
                const patient = { ...CONFIG, lookupTimeoutMs: 10 };
                expectObservable(
                    annotationsEffects.lookUpVisible(
                        hot('v', { v: visible('A') }),
                        store as Store,
                        api,
                        ONLINE,
                        patient,
                    ),
                ).toBe('s 9ms f', {
                    s: annotationsActions.imageLookupStarted({ imageId: 'A' }),
                    f: annotationsActions.imageLookupFailed({
                        imageId: 'A',
                        error: createAppError('network.unavailable'),
                    }),
                });
            });
        });

        it('FR-019, PWA FR-012: offline, nothing is looked up', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, flush }) => {
                const api = { lookup: vi.fn() };
                const seen = timeline(
                    annotationsEffects.lookUpVisible(
                        hot('v', { v: visible('A') }),
                        store as Store,
                        api,
                        OFFLINE,
                        CONFIG,
                    ),
                );
                flush();
                expect(seen).toEqual([]);
                expect(api.lookup).not.toHaveBeenCalled();
            });
        });
    });
    describe('annotated-images: a fetched title is kept (D2)', () => {
        const named = (title: string): SearchResult => ({ ...result('PIA1', 400, 300), title });
        const lookedUp = (title: string): Action =>
            annotationsActions.imageLookedUp({ imageId: 'PIA1', result: named(title) });

        it("FR-008, D2: an untitled image takes the library's title through the title path, so it is saved and synced", () => {
            store.overrideSelector(selectImageEntities, { PIA1: IMAGE });
            const write = annotationsActions.frameMeasured({
                imageId: 'PIA1',
                width: 400,
                height: 300,
                title: 'Nearside of the Moon',
            });
            scheduler.run(({ hot, expectObservable }) => {
                expectObservable(
                    annotationsEffects.keepFetchedTitle(
                        hot('l', { l: lookedUp('  Nearside of the Moon ') }),
                        store as Store,
                    ),
                ).toBe('w', { w: write });
            });
            // The same write the viewer makes: the persisted and synced snapshot carries the title.
            const state = [annotationsActions.hydrated({ images: [IMAGE], polygons: [POLYGON] }), write].reduce(
                annotationsReducer,
                initialAnnotationsState,
            );
            expect(selectPersistable.projector(state.images, [POLYGON]).images).toEqual([
                { ...IMAGE, title: 'Nearside of the Moon' },
            ]);
        });

        it("QA 2026-12-07 BUG 2: a whitespace-only stored title is replaced by the library's", () => {
            store.overrideSelector(selectImageEntities, { PIA1: { ...IMAGE, title: '  ' } });
            scheduler.run(({ hot, expectObservable }) => {
                expectObservable(
                    annotationsEffects.keepFetchedTitle(hot('l', { l: lookedUp('Library') }), store as Store),
                ).toBe('w', {
                    w: annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300, title: 'Library' }),
                });
            });
        });

        it('FR-008: a stored title is never replaced, a blank one is never written, a missing image changes nothing', () => {
            scheduler.run(({ hot, expectObservable }) => {
                store.overrideSelector(selectImageEntities, { PIA1: { ...IMAGE, title: 'Mine' } });
                expectObservable(
                    annotationsEffects.keepFetchedTitle(hot('l', { l: lookedUp('Library') }), store as Store),
                ).toBe('');
            });
            scheduler.run(({ hot, expectObservable }) => {
                store.overrideSelector(selectImageEntities, { PIA1: IMAGE });
                expectObservable(
                    annotationsEffects.keepFetchedTitle(hot('l', { l: lookedUp('   ') }), store as Store),
                ).toBe('');
            });
            scheduler.run(({ hot, expectObservable }) => {
                store.overrideSelector(selectImageEntities, {});
                expectObservable(
                    annotationsEffects.keepFetchedTitle(hot('l', { l: lookedUp('Library') }), store as Store),
                ).toBe('');
            });
            scheduler.run(({ hot, expectObservable }) => {
                const missing = annotationsActions.imageLookedUp({ imageId: 'PIA1', result: null });
                expectObservable(annotationsEffects.keepFetchedTitle(hot('l', { l: missing }), store as Store)).toBe(
                    '',
                );
            });
        });
    });
    describe('annotated-images: images saved for offline use (FR-019)', () => {
        const known = (ids: readonly string[] | null, thumbnails: Record<string, string> = {}): Action =>
            annotationsActions.savedOfflineKnown({ ids, thumbnails });
        const NO_IMAGES = { source: vi.fn() } as unknown as OfflineImages;
        const thumb = (id: string): string => `https://images-assets.nasa.gov/image/${id}/${id}~thumb.jpg`;

        it('FR-019: the panel opened offline learns which images are saved; online again, the marks go at once', () => {
            scheduler.run(({ hot, cold, expectObservable }) => {
                const offline = {
                    savedImageIds: vi.fn(() => cold('-(i|)', { i: ['A'] })),
                    savedThumbnailUrls: vi.fn(() => cold('(t|)', { t: {} })),
                } as unknown as OfflineStore;
                const open$ = hot('f-t', { f: false, t: true });
                const online$ = hot('t-f---t', { t: true, f: false });
                expectObservable(
                    annotationsEffects.markSavedOffline(open$, online$, offline, NO_IMAGES, of(['A'])),
                ).toBe('n--k--n', { n: known(null), k: known(['A']) });
            });
        });

        it('FR-019: the connection lost with the panel open reads the saved images then; closed, nothing is read', () => {
            scheduler.run(({ hot, cold, expectObservable, flush }) => {
                const offline = {
                    savedImageIds: vi.fn(() => cold('(i|)', { i: ['B'] })),
                    savedThumbnailUrls: vi.fn(() => cold('(t|)', { t: {} })),
                } as unknown as OfflineStore;
                const open$ = hot('t---f', { t: true, f: false });
                const online$ = hot('t-f---', { t: true, f: false });
                expectObservable(
                    annotationsEffects.markSavedOffline(open$, online$, offline, NO_IMAGES, of(['B'])),
                ).toBe('n-k', { n: known(null), k: known(['B']) });
                flush();
                expect(offline.savedImageIds).toHaveBeenCalledTimes(1);
            });
        });

        it('QA 2026-12-07 BUG 1: offline, the saved thumbnails of the annotated images are shown from the device', () => {
            scheduler.run(({ hot, cold, expectObservable, flush }) => {
                const offline = {
                    savedImageIds: vi.fn(() => cold('(i|)', { i: [] })),
                    savedThumbnailUrls: vi.fn(() => cold('(t|)', { t: { A: thumb('A'), X: thumb('X') } })),
                } as unknown as OfflineStore;
                const images = { source: vi.fn(() => cold('(s|)', { s: 'blob:A' })) } as unknown as OfflineImages;
                const open$ = hot('t', { t: true });
                const online$ = hot('f', { f: false });
                expectObservable(
                    annotationsEffects.markSavedOffline(open$, online$, offline, images, of(['A', 'B'])),
                ).toBe('k', { k: known([], { A: 'blob:A' }) });
                flush();
                // Only the annotated images' thumbnails are read, not every saved one.
                expect(images.source).toHaveBeenCalledTimes(1);
                expect(images.source).toHaveBeenCalledWith(`thumbnail:${thumb('A')}`);
            });
        });
    });
    describe('annotated-images: opening an image from the panel (FR-012–FR-015)', () => {
        const STORED: AnnotatedImage = { id: 'PIA1', frameWidth: 640, frameHeight: 480, title: 'Moon' };
        const chosen = (imageId = 'PIA1'): Action => annotationsActions.annotatedImageChosen({ imageId });

        function open(
            actions$: Observable<Action>,
            dialog: Pick<LazyDialog, 'open'>,
            logger: AppLogger = QUIET,
        ): Observable<Action> {
            return annotationsEffects.openViewer(
                actions$,
                dialog,
                () => of(FakeEditorComponent),
                false,
                () => of(null),
                logger,
                SILENT,
                store,
            );
        }

        it('FR-012, FR-015: the viewer opens as from the results, with the looked-up image and focus restored on close', () => {
            const moon = result('PIA1', 640, 480);
            store.overrideSelector(selectImageEntities, { PIA1: STORED });
            store.overrideSelector(selectLookups, { PIA1: { status: 'found', result: moon } });
            const { dialog, calls } = fakeDialog(() => NEVER);
            scheduler.run(({ hot, expectObservable }) => {
                expectObservable(open(hot('-c', { c: chosen() }), dialog)).toBe('-v', {
                    v: annotationsActions.viewerOpened({ image: STORED, isFromPanel: true }),
                });
            });
            expect(calls).toHaveLength(1);
            expect(calls[0]?.config).toMatchObject({
                data: { result: moon, isFromPanel: true },
                width: '96vw',
                panelClass: 'app-polygon-editor',
                restoreFocus: true,
                autoFocus: 'first-tabbable',
                position: { top: '24px' },
            });
        });

        it('FR-012: without a found lookup the viewer opens at once from the stored image; its picture is looked up there', () => {
            store.overrideSelector(selectImageEntities, { PIA1: STORED });
            store.overrideSelector(selectLookups, { PIA1: { status: 'loading' } });
            const { dialog, calls } = fakeDialog(() => NEVER);
            scheduler.run(({ hot, expectObservable }) => {
                expectObservable(open(hot('c', { c: chosen() }), dialog)).toBe('v', {
                    v: annotationsActions.viewerOpened({ image: STORED, isFromPanel: true }),
                });
            });
            expect(calls[0]?.config.data).toEqual({
                result: { id: 'PIA1', title: 'Moon', dateCreated: '', center: null, thumbnailUrl: null, image: null },
                isFromPanel: true,
            });
        });

        it('FR-018: an image known only by its polygons (from another device) still opens', () => {
            store.overrideSelector(selectImageEntities, {});
            store.overrideSelector(selectLookups, {});
            const { dialog, calls } = fakeDialog(() => NEVER);
            scheduler.run(({ hot, expectObservable }) => {
                expectObservable(open(hot('c', { c: chosen('PIA7') }), dialog)).toBe('v', {
                    v: annotationsActions.viewerOpened({ image: { id: 'PIA7' }, isFromPanel: true }),
                });
            });
            expect(calls[0]?.config.data?.result).toMatchObject({ id: 'PIA7', title: '', image: null });
        });

        it('FR-013: no phrase gains a use — the effect says only that the viewer opened and closed, never resultActivated', () => {
            store.overrideSelector(selectImageEntities, { PIA1: STORED });
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, cold, expectObservable }) => {
                const { dialog } = fakeDialog(() => cold('--c|', { c: undefined }));
                expectObservable(open(hot('c', { c: chosen() }), dialog)).toBe('v-x', {
                    v: annotationsActions.viewerOpened({ image: STORED, isFromPanel: true }),
                    x: annotationsActions.viewerClosed(),
                });
            });
        });

        it('review MEDIUM 4: one viewer at a time — a result and a panel image chosen together open one dialog', () => {
            store.overrideSelector(selectImageEntities, { PIA1: STORED });
            store.overrideSelector(selectLookups, {});
            const moon = result('PIA2', 640, 480);
            const { dialog, calls } = fakeDialog(() => NEVER);
            scheduler.run(({ hot, expectObservable }) => {
                const actions$ = hot('(ac)', {
                    a: searchActions.resultActivated({ id: 'PIA2' }),
                    c: chosen(),
                });
                expectObservable(
                    annotationsEffects.openViewer(
                        actions$,
                        dialog,
                        () => of(FakeEditorComponent),
                        false,
                        () => of(moon),
                        QUIET,
                        SILENT,
                        store as Store,
                    ),
                ).toBe('v', {
                    v: annotationsActions.viewerOpened({
                        image: { id: 'PIA2', frameWidth: 640, frameHeight: 480, title: 'Title PIA2' },
                    }),
                });
            });
            expect(calls).toHaveLength(1);
        });

        it('FR-012 (review): an editor that cannot open is logged and the next choice still opens it', () => {
            store.overrideSelector(selectImageEntities, { PIA1: STORED });
            store.overrideSelector(selectLookups, {});
            const warn = vi.fn();
            let attempt = 0;
            const dialog: Pick<LazyDialog, 'open'> = {
                open: <T, _D, R>(): Observable<MatDialogRef<T, R>> => {
                    attempt += 1;
                    return attempt === 1
                        ? throwError(() => new Error('chunk failed'))
                        : of({ afterClosed: () => NEVER } as unknown as MatDialogRef<T, R>);
                },
            };
            scheduler.run(({ hot, expectObservable }) => {
                expectObservable(open(hot('a-b', { a: chosen(), b: chosen() }), dialog, { warn, error: vi.fn() })).toBe(
                    '--v',
                    { v: annotationsActions.viewerOpened({ image: STORED, isFromPanel: true }) },
                );
            });
            expect(warn).toHaveBeenCalledWith(
                'The image editor could not open',
                expect.objectContaining({ id: 'PIA1' }),
            );
        });
    });
    describe('annotated-images: the picture of a viewer opened from the panel (FR-012, FR-016, FR-019)', () => {
        const ONLINE = (): boolean => true;
        const OFFLINE = (): boolean => false;
        const moon = result('PIA1', 640, 480);
        const fromPanel = annotationsActions.viewerOpened({ image: IMAGE, isFromPanel: true });
        const retried = annotationsActions.viewerRetried({ imageId: 'PIA1' });
        const network = (image: SearchImage | null = moon.image): Action =>
            annotationsActions.viewerImageResolved({
                imageId: 'PIA1',
                source: image === null ? { kind: 'network' } : { kind: 'network', image },
            });

        it('FR-012: a found lookup gives the picture at once, without asking the library again', () => {
            store.overrideSelector(selectLookups, { PIA1: { status: 'found', result: moon } });
            scheduler.run(({ hot, expectObservable }) => {
                const api = { lookup: vi.fn() };
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        hot('o', { o: fromPanel }),
                        ONLINE,
                        {} as OfflineImages,
                        store as Store,
                        api,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('n', { n: network() });
                scheduler.flush();
                expect(api.lookup).not.toHaveBeenCalled();
            });
        });

        it('FR-012: without one, the library is asked; the picture follows its answer, which the panel keeps too', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = { lookup: vi.fn(() => cold('-f|', { f: moon })) };
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        hot('o', { o: fromPanel }),
                        ONLINE,
                        {} as OfflineImages,
                        store as Store,
                        api,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('s(ln)', {
                    s: annotationsActions.imageLookupStarted({ imageId: 'PIA1' }),
                    l: annotationsActions.imageLookedUp({ imageId: 'PIA1', result: moon }),
                    n: network(),
                });
            });
        });

        it('FR-016: an image the library no longer has, or a failed lookup, leaves the viewer without a picture — its error', () => {
            store.overrideSelector(selectLookups, {});
            const error = createAppError('network.unavailable', { status: 503 });
            scheduler.run(({ hot, cold, expectObservable }) => {
                const api = {
                    lookup: vi
                        .fn()
                        .mockReturnValueOnce(cold('m|', { m: null }))
                        .mockReturnValueOnce(cold('#', undefined, error)),
                };
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        hot('o----t', { o: fromPanel, t: retried }),
                        ONLINE,
                        {} as OfflineImages,
                        store as Store,
                        api,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('(smn)(sfn)', {
                    s: annotationsActions.imageLookupStarted({ imageId: 'PIA1' }),
                    m: annotationsActions.imageLookedUp({ imageId: 'PIA1', result: null }),
                    f: annotationsActions.imageLookupFailed({ imageId: 'PIA1', error }),
                    n: network(null),
                });
            });
        });

        it('review MEDIUM 5: a lookup that never answers leaves the viewer on its error, not loading for ever', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, expectObservable }) => {
                const api = { lookup: vi.fn(() => NEVER) };
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        hot('o', { o: fromPanel }),
                        ONLINE,
                        {} as OfflineImages,
                        store as Store,
                        api,
                        { ...DEFAULT_ANNOTATED_IMAGES_CONFIG, lookupTimeoutMs: 10 },
                    ),
                ).toBe('s 9ms (fn)', {
                    s: annotationsActions.imageLookupStarted({ imageId: 'PIA1' }),
                    f: annotationsActions.imageLookupFailed({
                        imageId: 'PIA1',
                        error: createAppError('network.unavailable'),
                    }),
                    n: network(null),
                });
            });
        });

        it('FR-016: "Try again" on a viewer opened from the results never asks the library', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, expectObservable }) => {
                const api = { lookup: vi.fn() };
                const actions$ = hot('o-t', { o: annotationsActions.viewerOpened({ image: IMAGE }), t: retried });
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        actions$,
                        ONLINE,
                        {} as OfflineImages,
                        store as Store,
                        api,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('n-n', { n: network(null) });
                scheduler.flush();
                expect(api.lookup).not.toHaveBeenCalled();
            });
        });

        it('FR-019: offline, the saved picture or "not available offline" as from the results — the library is not asked', () => {
            store.overrideSelector(selectLookups, {});
            scheduler.run(({ hot, cold, expectObservable }) => {
                const images = { source: vi.fn(() => cold('n|', { n: null })) } as unknown as OfflineImages;
                const api = { lookup: vi.fn() };
                expectObservable(
                    annotationsEffects.resolveViewerImage(
                        hot('o', { o: fromPanel }),
                        OFFLINE,
                        images,
                        store as Store,
                        api,
                        DEFAULT_ANNOTATED_IMAGES_CONFIG,
                    ),
                ).toBe('u', {
                    u: annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'unavailable' } }),
                });
                scheduler.flush();
                expect(api.lookup).not.toHaveBeenCalled();
            });
        });
    });
});
