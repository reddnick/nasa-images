import { Action } from '@ngrx/store';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { createAppError } from '../../../core/error/app-error';
import { SearchResult } from '../../search';
import { AnnotatedImage, Polygon, Vertex } from '../data/annotation.models';

import { annotationsActions, NewPolygon } from './annotations.actions';
import { AnnotationsState, createAnnotationsReducer, initialAnnotationsState } from './annotations.reducer';
import { selectStoredAnnotations, selectViewerOpen } from './annotations.selectors';

const reducer = createAnnotationsReducer({ ...DEFAULT_ANNOTATIONS_CONFIG, maxPolygonsPerImage: 3, maxVertices: 5 });
const reduce = (...actions: Action[]): AnnotationsState =>
    actions.reduce((state, action) => reducer(state, action), initialAnnotationsState);

const IMAGE: AnnotatedImage = { id: 'PIA1', frameWidth: 400, frameHeight: 300 };
const TRIANGLE: readonly Vertex[] = [
    { x: 10, y: 10 },
    { x: 100, y: 10 },
    { x: 50, y: 80 },
];
const drawn = (id: string, imageId = 'PIA1', vertices: readonly Vertex[] = TRIANGLE): NewPolygon => ({
    id,
    imageId,
    vertices,
    createdAt: 1_000,
});
const add = (id: string, imageId = 'PIA1', vertices: readonly Vertex[] = TRIANGLE): Action =>
    annotationsActions.polygonAdded({ polygon: drawn(id, imageId, vertices) });
const open = (image: AnnotatedImage | { readonly id: string } = IMAGE): Action =>
    annotationsActions.viewerOpened({ image });
const polygon = (state: AnnotationsState, id: string): Polygon | undefined => state.polygons.entities[id];

describe('annotations reducer', () => {
    it('starts empty and not hydrated', () => {
        expect(reduce()).toMatchObject({ hydrated: false, images: { ids: [] }, polygons: { ids: [] } });
    });

    it('FR-016, FR-017: hydration replaces both collections and marks the state hydrated', () => {
        const stored: Polygon = { ...drawn('a'), rotation: 0.5, colorIndex: 2, order: 4, changedAt: 1_500 };
        const state = reduce(open(), add('x'), annotationsActions.hydrated({ images: [IMAGE], polygons: [stored] }));
        expect(state.hydrated).toBe(true);
        expect(state.polygons.ids).toEqual(['a']);
        expect(polygon(state, 'a')).toEqual(stored);
        expect(state.images.entities['PIA1']).toEqual(IMAGE);
    });

    it('FR-001, FR-014: opening an image records its frame once; a known frame is never overwritten', () => {
        const first = reduce(open());
        expect(first.images.entities['PIA1']).toEqual(IMAGE);
        const again = reducer(first, open({ id: 'PIA1', frameWidth: 800, frameHeight: 600 }));
        expect(again).toBe(first);
        expect(reduce(open({ id: 'PIA2' })).images.ids).toEqual([]);
    });

    it('FR-002, FR-023: the first measured frame of an image is recorded', () => {
        const state = reduce(
            open({ id: 'PIA2' }),
            annotationsActions.frameMeasured({ imageId: 'PIA2', width: 640, height: 480 }),
        );
        expect(state.images.entities['PIA2']).toEqual({ id: 'PIA2', frameWidth: 640, frameHeight: 480 });
    });

    it('FR-023, FR-024: a different measured frame rescales the polygons, so they stay over the same points', () => {
        const state = reduce(
            open(),
            add('a'),
            annotationsActions.frameMeasured({ imageId: 'PIA1', width: 800, height: 150 }),
        );
        expect(polygon(state, 'a')?.vertices).toEqual([
            { x: 20, y: 5 },
            { x: 200, y: 5 },
            { x: 100, y: 40 },
        ]);
        expect(state.images.entities['PIA1']).toEqual({ id: 'PIA1', frameWidth: 800, frameHeight: 150 });
        const same = reducer(state, annotationsActions.frameMeasured({ imageId: 'PIA1', width: 800, height: 150 }));
        expect(same).toBe(state);
    });

    it('FR-007, FR-010, FR-013, FR-015: an added polygon is unrotated, takes the next colour and goes on top', () => {
        const state = reduce(open(), add('a'), add('b'), add('c', 'PIA2'));
        expect(polygon(state, 'a')).toMatchObject({ rotation: 0, colorIndex: 0, order: 0 });
        expect(polygon(state, 'b')).toMatchObject({ rotation: 0, colorIndex: 1, order: 1 });
        expect(polygon(state, 'c')).toMatchObject({ colorIndex: 0, order: 0 });
    });

    it('FR-010: colours go round the palette', () => {
        const big = createAnnotationsReducer({ ...DEFAULT_ANNOTATIONS_CONFIG, maxPolygonsPerImage: 20 });
        const ids = Array.from({ length: DEFAULT_ANNOTATIONS_CONFIG.palette.length + 1 }, (_, i) => `p${i}`);
        const state = ids.map(id => add(id)).reduce((s, a) => big(s, a), initialAnnotationsState);
        expect(state.polygons.entities[ids.at(-1) ?? '']?.colorIndex).toBe(0);
    });

    it('FR-011: past the polygon limit, or with too few or too many vertices, nothing is added', () => {
        const full = reduce(add('a'), add('b'), add('c'));
        expect(reducer(full, add('d'))).toBe(full);
        const two: Vertex[] = [
            { x: 0, y: 0 },
            { x: 5, y: 5 },
        ];
        const six = Array.from({ length: 6 }, (_, i) => ({ x: i * 10, y: (i % 2) * 10 }));
        expect(reduce(add('x', 'PIA1', two)).polygons.ids).toEqual([]);
        expect(reduce(add('y', 'PIA1', six)).polygons.ids).toEqual([]);
    });

    it('FR-013, FR-018, FR-020: a finished move or rotation replaces the vertices or the angle', () => {
        const moved = TRIANGLE.map(v => ({ x: v.x + 5, y: v.y + 7 }));
        const state = reduce(
            add('a'),
            annotationsActions.polygonMoved({ id: 'a', vertices: moved, at: 2_000 }),
            annotationsActions.polygonRotated({ id: 'a', rotation: 0.75, at: 3_000 }),
        );
        expect(polygon(state, 'a')).toMatchObject({ vertices: moved, rotation: 0.75 });
    });

    it('FR-020, FR-022: a rotation is kept within (-π, π]', () => {
        const turned = reduce(
            add('a'),
            annotationsActions.polygonRotated({ id: 'a', rotation: (3 * Math.PI) / 2, at: 2_000 }),
        );
        expect(polygon(turned, 'a')?.rotation).toBeCloseTo(-Math.PI / 2, 12);
        const half = reduce(add('a'), annotationsActions.polygonRotated({ id: 'a', rotation: -Math.PI, at: 2_000 }));
        expect(polygon(half, 'a')?.rotation).toBeCloseTo(Math.PI, 12);
    });

    it('FR-013: a move or rotation of an unknown polygon changes nothing', () => {
        const before = reduce(add('a'));
        expect(reducer(before, annotationsActions.polygonMoved({ id: 'zz', vertices: TRIANGLE, at: 2_000 }))).toBe(
            before,
        );
        expect(reducer(before, annotationsActions.polygonRotated({ id: 'zz', rotation: 1, at: 2_000 }))).toBe(before);
    });

    it('FR-027: one polygon can be removed, or every polygon of one image; the frame stays', () => {
        const state = reduce(open(), add('a'), add('b'), add('c', 'PIA2'));
        expect(reducer(state, annotationsActions.polygonRemoved({ id: 'a' })).polygons.ids).toEqual(['b', 'c']);
        const cleared = reducer(state, annotationsActions.imageCleared({ imageId: 'PIA1' }));
        expect(cleared.polygons.ids).toEqual(['c']);
        expect(cleared.images.entities['PIA1']).toEqual(IMAGE);
    });

    it('FR-015: a polygon added after a removal still goes on top', () => {
        const state = reduce(add('a'), add('b'), annotationsActions.polygonRemoved({ id: 'a' }), add('c'));
        expect(polygon(state, 'c')?.order).toBe(2);
    });

    describe('sync seams (sync plan «Tier 1 model additions»)', () => {
        it('sync FR-006: a closed polygon changed last when it was created', () => {
            expect(polygon(reduce(add('a')), 'a')?.changedAt).toBe(1_000);
        });

        it('sync FR-006: a finished move or rotation records when it happened', () => {
            const moved = reduce(add('a'), annotationsActions.polygonMoved({ id: 'a', vertices: TRIANGLE, at: 2_000 }));
            expect(polygon(moved, 'a')?.changedAt).toBe(2_000);
            const turned = reducer(moved, annotationsActions.polygonRotated({ id: 'a', rotation: 0.3, at: 3_000 }));
            expect(polygon(turned, 'a')?.changedAt).toBe(3_000);
        });

        it('sync FR-006: a frame rescale is not a change by the user — the time stays', () => {
            const state = reduce(
                open(),
                add('a'),
                annotationsActions.frameMeasured({ imageId: 'PIA1', width: 800, height: 600 }),
            );
            expect(polygon(state, 'a')?.changedAt).toBe(1_000);
        });

        it("sync FR-007: opening an image records the search result's title, also on a known frame", () => {
            const titled = reduce(open({ ...IMAGE, title: 'Gale crater' }));
            expect(titled.images.entities['PIA1']).toEqual({ ...IMAGE, title: 'Gale crater' });
            const later = reducer(reduce(open()), open({ id: 'PIA1', title: 'Gale crater' }));
            expect(later.images.entities['PIA1']).toEqual({ ...IMAGE, title: 'Gale crater' });
            expect(reducer(titled, open({ id: 'PIA1', title: 'Gale crater' }))).toBe(titled);
        });

        it('sync FR-007: an image first known by its measured frame keeps the title it was opened with', () => {
            const state = reduce(
                open({ id: 'PIA2', title: 'Olympus Mons' }),
                annotationsActions.frameMeasured({ imageId: 'PIA2', width: 640, height: 480, title: 'Olympus Mons' }),
            );
            expect(state.images.entities['PIA2']).toEqual({
                id: 'PIA2',
                frameWidth: 640,
                frameHeight: 480,
                title: 'Olympus Mons',
            });
            const rescaled = reducer(
                state,
                annotationsActions.frameMeasured({ imageId: 'PIA2', width: 320, height: 240 }),
            );
            expect(rescaled.images.entities['PIA2']?.title).toBe('Olympus Mons');
        });
    });

    describe('sync FR-009, FR-010, FR-011: records from the account and the gesture gate', () => {
        const remote = (overrides: Partial<Polygon> = {}): Polygon => ({
            ...drawn('r1'),
            rotation: 0.4,
            colorIndex: 3,
            order: 7,
            changedAt: 9_000,
            ...overrides,
        });

        it('remote records are applied as given: images, polygons and removals', () => {
            const state = reduce(
                open(),
                add('a'),
                add('b'),
                annotationsActions.remoteApplied({
                    images: [
                        { id: 'PIA1', frameWidth: 400, frameHeight: 300, title: 'Gale crater' },
                        { id: 'PIA9', frameWidth: 10, frameHeight: 20 },
                    ],
                    polygons: [remote(), remote({ id: 'a', order: 5 })],
                    removedPolygonIds: ['b', 'unknown'],
                }),
            );
            expect(state.images.entities['PIA1']?.title).toBe('Gale crater');
            expect(state.images.entities['PIA9']).toEqual({ id: 'PIA9', frameWidth: 10, frameHeight: 20 });
            expect(polygon(state, 'r1')).toEqual(remote());
            expect(polygon(state, 'a')).toEqual(remote({ id: 'a', order: 5 }));
            expect(state.polygons.ids).not.toContain('b');
        });

        it("sync FR-010 (web review, 2026-12-04): a remote removal of an image's last polygon keeps its frame, as a local one does", () => {
            const state = reduce(
                open(),
                add('a'),
                annotationsActions.remoteApplied({ images: [], polygons: [], removedPolygonIds: ['a'] }),
            );
            expect(state.polygons.ids).toEqual([]);
            expect(state.images.ids).toEqual(['PIA1']);
        });

        it('the account already applied the limits: no cap is applied again', () => {
            const many = ['r1', 'r2', 'r3', 'r4'].map(id => remote({ id }));
            const state = reduce(
                annotationsActions.remoteApplied({ images: [IMAGE], polygons: many, removedPolygonIds: [] }),
            );
            expect(state.polygons.ids).toHaveLength(4);
        });

        it('sync FR-010 (changed 2026-12-04): held records are stored at once but shown only when applied; a whole copy ends the hold', () => {
            const held = reduce(
                open(),
                add('a'),
                annotationsActions.gestureChanged({ active: true }),
                annotationsActions.remoteHeld({ images: [], polygons: [remote()], removedPolygonIds: ['a'] }),
            );
            expect(held.polygons.ids).toEqual(['a']);
            const stored = selectStoredAnnotations.projector(held);
            expect(stored.polygons.map(p => p.id)).toEqual(['r1']);
            expect(stored.images.map(image => image.id)).toEqual(['PIA1']);

            const shown = reducer(
                held,
                annotationsActions.remoteApplied({ images: [], polygons: [remote()], removedPolygonIds: ['a'] }),
            );
            expect(shown.polygons.ids).toEqual(['r1']);
            expect(shown.heldRemote).toBeNull();
            expect(reducer(held, annotationsActions.hydrated({ images: [], polygons: [] })).heldRemote).toBeNull();
        });

        it('a gesture is in progress from its start to its end, whatever is restored meanwhile', () => {
            expect(reduce().gestureActive).toBe(false);
            const busy = reduce(annotationsActions.gestureChanged({ active: true }));
            expect(busy.gestureActive).toBe(true);
            expect(reducer(busy, annotationsActions.hydrated({ images: [], polygons: [] })).gestureActive).toBe(true);
            expect(reducer(busy, annotationsActions.gestureChanged({ active: false })).gestureActive).toBe(false);
        });
    });

    describe('PWA: the viewer image source', () => {
        it('FR-006, FR-012: opening the viewer leaves its picture pending until its source is known', () => {
            const resolved = reduce(
                open(),
                annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'saved', src: 'blob:1' } }),
            );
            expect(resolved.viewerImage).toEqual({ imageId: 'PIA1', source: { kind: 'saved', src: 'blob:1' } });
            expect(reducer(resolved, open({ id: 'PIA2' })).viewerImage).toBeNull();
        });

        it('FR-012: an image not saved while offline is unavailable; online it comes from the network', () => {
            expect(
                reduce(
                    open(),
                    annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'unavailable' } }),
                ).viewerImage,
            ).toEqual({ imageId: 'PIA1', source: { kind: 'unavailable' } });
            expect(
                reduce(open(), annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'network' } }))
                    .viewerImage,
            ).toEqual({ imageId: 'PIA1', source: { kind: 'network' } });
        });

        it('User Story 2 scenario 5: "Try again" sends the picture back to pending, polygons untouched', () => {
            const state = reduce(
                open(),
                add('a'),
                annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'unavailable' } }),
                annotationsActions.viewerRetried({ imageId: 'PIA1' }),
            );
            expect(state.viewerImage).toBeNull();
            expect(state.polygons.ids).toEqual(['a']);
        });
    });

    it('QA 2026-12-06 SPEC-GAP: the viewer is open from its opening to its closing (PWA FR-015)', () => {
        expect(selectViewerOpen.projector(reduce(open()))).toBe(true);
        expect(selectViewerOpen.projector(reduce(open(), annotationsActions.viewerClosed()))).toBe(false);
        expect(selectViewerOpen.projector(initialAnnotationsState)).toBe(false);
    });
    describe('annotated-images: lookups, the panel and the saved ids', () => {
        const found: SearchResult = {
            id: 'PIA1',
            title: 'Nearside of the Moon',
            dateCreated: '2009-09-24T18:00:22Z',
            center: null,
            thumbnailUrl: 'https://images-assets.nasa.gov/image/PIA1/PIA1~thumb.jpg',
            image: null,
        };
        const error = createAppError('network.unavailable', { status: 503 });

        it('starts with no lookups, the panel closed and no saved ids known', () => {
            expect(reduce()).toMatchObject({
                lookups: {},
                imagesPanel: { isOpen: false, savedOfflineIds: null, savedOfflineThumbnails: {} },
            });
        });

        it('FR-004: the panel opens and closes; the same state again changes nothing', () => {
            const opened = reduce(annotationsActions.imagesPanelToggled({ open: true }));
            expect(opened.imagesPanel.isOpen).toBe(true);
            expect(reducer(opened, annotationsActions.imagesPanelToggled({ open: true }))).toBe(opened);
            expect(reducer(opened, annotationsActions.imagesPanelToggled({ open: false })).imagesPanel.isOpen).toBe(
                false,
            );
        });

        it('FR-010: items becoming visible are a request, not a state change', () => {
            const state = reduce();
            expect(reducer(state, annotationsActions.imagesVisible({ ids: ['PIA1'] }))).toBe(state);
        });

        it('FR-007, FR-008: a lookup is loading, then found with its result or missing', () => {
            const started = reduce(annotationsActions.imageLookupStarted({ imageId: 'PIA1' }));
            expect(started.lookups['PIA1']).toEqual({ status: 'loading' });
            const done = reducer(started, annotationsActions.imageLookedUp({ imageId: 'PIA1', result: found }));
            expect(done.lookups['PIA1']).toEqual({ status: 'found', result: found });
            const gone = reducer(started, annotationsActions.imageLookedUp({ imageId: 'PIA1', result: null }));
            expect(gone.lookups['PIA1']).toEqual({ status: 'missing' });
        });

        it('FR-016, D3: a failed lookup keeps its error, so it is tried again the next time it is shown', () => {
            const state = reduce(
                annotationsActions.imageLookupStarted({ imageId: 'PIA1' }),
                annotationsActions.imageLookupFailed({ imageId: 'PIA1', error }),
            );
            expect(state.lookups['PIA1']).toEqual({ status: 'failed', error });
        });

        it("FR-017: a new copy of the polygons drops the lookups of images it no longer holds (an account's, after sign-out)", () => {
            const state = reduce(
                annotationsActions.imageLookedUp({ imageId: 'PIA1', result: found }),
                annotationsActions.imageLookedUp({ imageId: 'PIA2', result: null }),
                annotationsActions.hydrated({ images: [IMAGE], polygons: [] }),
            );
            expect(Object.keys(state.lookups)).toEqual(['PIA1']);
        });

        it('FR-019: the ids saved for offline use are known while offline and forgotten online', () => {
            const offline = reduce(
                annotationsActions.savedOfflineKnown({ ids: ['PIA1'], thumbnails: { PIA1: 'blob:1' } }),
            );
            expect(offline.imagesPanel.savedOfflineIds).toEqual(['PIA1']);
            // QA 2026-12-07 BUG 1: and the saved thumbnails, gone again online.
            expect(offline.imagesPanel.savedOfflineThumbnails).toEqual({ PIA1: 'blob:1' });
            expect(
                reducer(offline, annotationsActions.savedOfflineKnown({ ids: null, thumbnails: {} })).imagesPanel
                    .savedOfflineThumbnails,
            ).toEqual({});
            expect(
                reducer(offline, annotationsActions.savedOfflineKnown({ ids: null, thumbnails: {} })).imagesPanel
                    .savedOfflineIds,
            ).toBe(null);
        });

        it('FR-013: choosing an image is a request for the viewer, not a state change', () => {
            const state = reduce();
            expect(reducer(state, annotationsActions.annotatedImageChosen({ imageId: 'PIA1' }))).toBe(state);
        });

        it('QA 2026-12-07 BUG 2: a whitespace-only title counts as missing and is filled', () => {
            const blank = reduce(open({ ...IMAGE, title: '   ' }));
            const titled = reducer(
                blank,
                annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300, title: 'Moon' }),
            );
            expect(titled.images.entities['PIA1']?.title).toBe('Moon');
        });

        it("D2: a measured frame fills a known image's missing title, and never replaces a title it has", () => {
            const untitled = reduce(open());
            const titled = reducer(
                untitled,
                annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300, title: 'Moon' }),
            );
            expect(titled.images.entities['PIA1']).toEqual({ ...IMAGE, title: 'Moon' });
            const again = reducer(
                titled,
                annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300, title: 'Other' }),
            );
            expect(again).toBe(titled);
        });
    });
});
