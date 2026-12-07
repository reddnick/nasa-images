import { Action } from '@ngrx/store';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { AnnotatedImage, Polygon, Vertex } from '../data/annotation.models';

import { annotationsActions } from './annotations.actions';
import {
    ANNOTATIONS_FEATURE_KEY,
    AnnotationsState,
    createAnnotationsReducer,
    initialAnnotationsState,
} from './annotations.reducer';
import {
    selectAnnotatedImageCount,
    selectAnnotatedImageItems,
    selectAnnotationsHydrated,
    selectImagesPanelOffline,
    selectImagesPanelView,
    selectGestureActive,
    selectImage,
    selectPersistable,
    selectPolygonCount,
    selectPolygonsForImage,
    selectViewerImage,
} from './annotations.selectors';

const reducer = createAnnotationsReducer(DEFAULT_ANNOTATIONS_CONFIG);
const reduce = (...actions: Action[]): AnnotationsState =>
    actions.reduce((state, action) => reducer(state, action), initialAnnotationsState);
const root = (state: AnnotationsState, extra: object = {}): object => ({ [ANNOTATIONS_FEATURE_KEY]: state, ...extra });

const TRIANGLE: readonly Vertex[] = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 5, y: 8 },
];
const add = (id: string, imageId: string): Action =>
    annotationsActions.polygonAdded({ polygon: { id, imageId, vertices: TRIANGLE, createdAt: 1 } });

const STATE = reduce(
    annotationsActions.viewerOpened({ image: { id: 'A', frameWidth: 400, frameHeight: 300 } }),
    add('a1', 'A'),
    add('b1', 'B'),
    add('a2', 'A'),
    add('a3', 'A'),
    annotationsActions.polygonRemoved({ id: 'a2' }),
    add('a4', 'A'),
);

describe('annotations selectors', () => {
    it('FR-014, FR-015: the polygons of one image, bottom to top', () => {
        expect(selectPolygonsForImage('A')(root(STATE)).map(p => p.id)).toEqual(['a1', 'a3', 'a4']);
        expect(selectPolygonsForImage('B')(root(STATE)).map(p => p.id)).toEqual(['b1']);
        expect(selectPolygonsForImage('none')(root(STATE))).toEqual([]);
    });

    it("FR-014: the list keeps its reference while the image's polygons do not change", () => {
        const forA = selectPolygonsForImage('A');
        const before = forA(root(STATE, { other: 1 }));
        expect(forA(root(STATE, { other: 2 }))).toBe(before);
    });

    it('FR-011, FR-029: the count and the frame of one image', () => {
        expect(selectPolygonCount('A')(root(STATE))).toBe(3);
        expect(selectPolygonCount('none')(root(STATE))).toBe(0);
        expect(selectImage('A')(root(STATE))).toEqual({ id: 'A', frameWidth: 400, frameHeight: 300 });
        expect(selectImage('B')(root(STATE))).toBeNull();
    });

    it('FR-016: what is written to storage is every image and every polygon', () => {
        const persistable = selectPersistable(root(STATE));
        expect(persistable.images.map(i => i.id)).toEqual(['A']);
        expect(persistable.polygons.map(p => p.id).sort()).toEqual(['a1', 'a3', 'a4', 'b1']);
    });

    it('FR-016: hydration is visible', () => {
        expect(selectAnnotationsHydrated(root(STATE))).toBe(false);
        expect(
            selectAnnotationsHydrated(root(reducer(STATE, annotationsActions.hydrated({ images: [], polygons: [] })))),
        ).toBe(true);
    });

    it('sync FR-011: polygons of one place in the stack are ordered by creation, then by id', () => {
        const at = (id: string, order: number, createdAt: number): Polygon => ({
            id,
            imageId: 'C',
            vertices: TRIANGLE,
            rotation: 0,
            colorIndex: 0,
            order,
            createdAt,
            changedAt: createdAt,
        });
        const state = reducer(
            STATE,
            annotationsActions.hydrated({
                images: [{ id: 'C', frameWidth: 10, frameHeight: 10 }],
                polygons: [at('z', 1, 5), at('y', 1, 5), at('x', 1, 4), at('w', 0, 9)],
            }),
        );
        expect(selectPolygonsForImage('C')(root(state)).map(p => p.id)).toEqual(['w', 'x', 'y', 'z']);
    });

    it('sync FR-010: whether a gesture is in progress', () => {
        expect(selectGestureActive(root(STATE))).toBe(false);
        const busy = reducer(STATE, annotationsActions.gestureChanged({ active: true }));
        expect(selectGestureActive(root(busy))).toBe(true);
    });

    it("PWA FR-006, FR-012: the viewer source of one image; another image's source is not its own", () => {
        const state = reduce(
            annotationsActions.viewerOpened({ image: { id: 'PIA1' } }),
            annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'saved', src: 'blob:1' } }),
        );
        expect(selectViewerImage('PIA1')(root(state))).toEqual({ kind: 'saved', src: 'blob:1' });
        expect(selectViewerImage('PIA2')(root(state))).toBeNull();
    });
});

describe('annotated-images selectors', () => {
    const image = (id: string, title?: string): AnnotatedImage => ({
        id,
        frameWidth: 400,
        frameHeight: 300,
        ...(title === undefined ? {} : { title }),
    });
    const polygon = (id: string, imageId: string, changedAt: number): Polygon => ({
        id,
        imageId,
        vertices: TRIANGLE,
        rotation: 0,
        colorIndex: 0,
        order: 0,
        createdAt: changedAt,
        changedAt,
    });
    const hydrate = (images: readonly AnnotatedImage[], polygons: readonly Polygon[], ...more: Action[]): object =>
        root(reduce(annotationsActions.hydrated({ images, polygons }), ...more));
    const ids = (state: object): readonly string[] => selectAnnotatedImageItems(state).map(item => item.id);

    it('FR-006, FR-007: one item per image with polygons, with its count; an image without polygons is not listed', () => {
        const state = hydrate(
            [image('A', 'Alpha'), image('B', 'Beta'), image('C', 'Gamma')],
            [polygon('a1', 'A', 10), polygon('b1', 'B', 20), polygon('b2', 'B', 5)],
        );
        expect(selectAnnotatedImageItems(state)).toEqual([
            {
                id: 'B',
                title: 'Beta',
                polygonCount: 2,
                changedAt: 20,
                thumbnailUrl: null,
                savedThumbnail: null,
                needsConnection: false,
            },
            {
                id: 'A',
                title: 'Alpha',
                polygonCount: 1,
                changedAt: 10,
                thumbnailUrl: null,
                savedThumbnail: null,
                needsConnection: false,
            },
        ]);
    });

    it('FR-006 (Q3): the image whose polygons changed most recently is first', () => {
        const state = hydrate(
            [image('A', 'A'), image('B', 'B'), image('C', 'C')],
            [polygon('a', 'A', 30), polygon('b', 'B', 50), polygon('c', 'C', 10)],
        );
        expect(ids(state)).toEqual(['B', 'A', 'C']);
    });

    it("FR-006: deleting a polygon does not move an image up — its time is its remaining polygons' latest", () => {
        const before = hydrate(
            [image('A', 'A'), image('B', 'B')],
            [polygon('a1', 'A', 10), polygon('a2', 'A', 40), polygon('b', 'B', 30)],
        );
        expect(ids(before)).toEqual(['A', 'B']);
        const after = hydrate(
            [image('A', 'A'), image('B', 'B')],
            [polygon('a1', 'A', 10), polygon('a2', 'A', 40), polygon('b', 'B', 30)],
            annotationsActions.polygonRemoved({ id: 'a2' }),
        );
        expect(ids(after)).toEqual(['B', 'A']);
    });

    it('FR-006: images with the same time are ordered by title, A to Z', () => {
        const state = hydrate(
            [image('1', 'mars'), image('2', 'Apollo'), image('3', 'Moon')],
            [polygon('p1', '1', 10), polygon('p2', '2', 10), polygon('p3', '3', 10)],
        );
        expect(selectAnnotatedImageItems(state).map(item => item.title)).toEqual(['Apollo', 'mars', 'Moon']);
    });

    it('FR-008: an image without a title reads "Untitled image" until the library names it', () => {
        const result = {
            id: 'A',
            title: '  Nearside of the Moon  ',
            dateCreated: '2009-09-24T18:00:22Z',
            center: null,
            thumbnailUrl: 'https://images-assets.nasa.gov/image/A/A~thumb.jpg',
            image: null,
        };
        const untitled = hydrate([image('A')], [polygon('a', 'A', 1)]);
        expect(selectAnnotatedImageItems(untitled)[0]).toMatchObject({ title: 'Untitled image', thumbnailUrl: null });
        const named = hydrate(
            [image('A')],
            [polygon('a', 'A', 1)],
            annotationsActions.imageLookedUp({ imageId: 'A', result }),
        );
        expect(selectAnnotatedImageItems(named)[0]).toMatchObject({
            title: 'Nearside of the Moon',
            thumbnailUrl: 'https://images-assets.nasa.gov/image/A/A~thumb.jpg',
        });
    });

    it('QA 2026-12-07 BUG 2: a whitespace-only stored title is no title — "Untitled image", then the library\'s', () => {
        const result = {
            id: 'A',
            title: 'Frost on Mars',
            dateCreated: '',
            center: null,
            thumbnailUrl: null,
            image: null,
        };
        const blank = hydrate([image('A', '   ')], [polygon('a', 'A', 1)]);
        expect(selectAnnotatedImageItems(blank)[0]?.title).toBe('Untitled image');
        const named = hydrate(
            [image('A', '   ')],
            [polygon('a', 'A', 1)],
            annotationsActions.imageLookedUp({ imageId: 'A', result }),
        );
        expect(selectAnnotatedImageItems(named)[0]?.title).toBe('Frost on Mars');
    });

    it("FR-008: a stored title wins over the library's", () => {
        const result = {
            id: 'A',
            title: 'Library title',
            dateCreated: '',
            center: null,
            thumbnailUrl: null,
            image: null,
        };
        const state = hydrate(
            [image('A', 'Mine')],
            [polygon('a', 'A', 1)],
            annotationsActions.imageLookedUp({ imageId: 'A', result }),
        );
        expect(selectAnnotatedImageItems(state)[0]?.title).toBe('Mine');
    });

    it('FR-017, FR-018: a polygon whose image record is not on this device is still listed', () => {
        const state = hydrate([], [polygon('d', 'D', 1)]);
        expect(selectAnnotatedImageItems(state)).toMatchObject([{ id: 'D', title: 'Untitled image', polygonCount: 1 }]);
    });

    it('FR-009: loading before the polygons are known, empty without annotated images, else the list', () => {
        expect(selectImagesPanelView(root(reduce()))).toEqual({ status: 'loading' });
        expect(selectImagesPanelView(hydrate([image('A', 'A')], []))).toEqual({ status: 'empty' });
        const ready = selectImagesPanelView(hydrate([image('A', 'A')], [polygon('a', 'A', 1)]));
        expect(ready).toMatchObject({ status: 'ready', items: [{ id: 'A' }] });
    });

    it('FR-021: the number of annotated images', () => {
        expect(selectAnnotatedImageCount(hydrate([], [polygon('a', 'A', 1), polygon('b', 'B', 1)]))).toBe(2);
        expect(selectAnnotatedImageCount(root(reduce()))).toBe(0);
    });

    it('FR-019: offline, an image not saved on the device needs a connection; online none does', () => {
        const offline = hydrate(
            [image('A', 'A'), image('B', 'B')],
            [polygon('a', 'A', 2), polygon('b', 'B', 1)],
            annotationsActions.savedOfflineKnown({ ids: ['A'], thumbnails: { B: 'blob:B' } }),
        );
        expect(selectAnnotatedImageItems(offline).map(item => [item.id, item.needsConnection])).toEqual([
            ['A', false],
            ['B', true],
        ]);
        expect(selectImagesPanelOffline(offline)).toBe(true);
        // QA 2026-12-07 BUG 1: a thumbnail saved on the device is the item's offline.
        expect(selectAnnotatedImageItems(offline).map(item => [item.id, item.savedThumbnail])).toEqual([
            ['A', null],
            ['B', 'blob:B'],
        ]);
        const online = hydrate([image('B', 'B')], [polygon('b', 'B', 1)]);
        expect(selectAnnotatedImageItems(online)[0]?.needsConnection).toBe(false);
        expect(selectImagesPanelOffline(online)).toBe(false);
    });

    it('review HIGH 1: the selector holds no state of its own — two stores never share an item', () => {
        const data = { images: [image('A', 'A')], polygons: [polygon('a', 'A', 1)] };
        const first = selectAnnotatedImageItems(root(reduce(annotationsActions.hydrated(data))));
        const second = selectAnnotatedImageItems(
            root(reduce(annotationsActions.gestureChanged({ active: true }), annotationsActions.hydrated(data))),
        );
        expect(second).toEqual(first);
        expect(second[0]).not.toBe(first[0]);
    });

    it('FR-011: the list is memoised — an unrelated change keeps the same items', () => {
        const state = reduce(
            annotationsActions.hydrated({ images: [image('A', 'A')], polygons: [polygon('a', 'A', 1)] }),
        );
        const first = selectAnnotatedImageItems(root(state));
        const next = reducer(state, annotationsActions.gestureChanged({ active: true }));
        expect(selectAnnotatedImageItems(root(next))).toBe(first);
    });
});
