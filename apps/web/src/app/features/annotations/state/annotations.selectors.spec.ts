import { Action } from '@ngrx/store';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { Polygon, Vertex } from '../data/annotation.models';

import { annotationsActions } from './annotations.actions';
import {
    ANNOTATIONS_FEATURE_KEY,
    AnnotationsState,
    createAnnotationsReducer,
    initialAnnotationsState,
} from './annotations.reducer';
import {
    selectAnnotationsHydrated,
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
