import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { NEVER } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { AnnotatedImage, Polygon } from '../data/annotation.models';
import { AnnotationsSnapshot, AnnotationsStorage } from '../data/annotations-storage';

import { annotationsActions } from './annotations.actions';
import { annotationsEffects } from './annotations.effects';
import { selectPersistable } from './annotations.selectors';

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
};
const SNAPSHOT: AnnotationsSnapshot = { images: [IMAGE], polygons: [POLYGON] };

describe('annotations effects', () => {
    let scheduler: TestScheduler;
    let store: MockStore;

    beforeEach(() => {
        scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
        TestBed.configureTestingModule({ providers: [provideMockStore()] });
        store = TestBed.inject(MockStore);
    });

    it('FR-016: the polygons are restored the moment the effects start, once, and storage is read then', () => {
        const storage = { load: vi.fn(() => SNAPSHOT) } as unknown as AnnotationsStorage;
        const effect = annotationsEffects.hydrate(storage);
        expect(storage.load).not.toHaveBeenCalled();
        scheduler.run(({ expectObservable }) => {
            expectObservable(effect).toBe('(h|)', { h: annotationsActions.hydrated(SNAPSHOT) });
        });
    });

    it('FR-016: a change another tab made re-hydrates this one', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const storage = {
                load: vi.fn(() => SNAPSHOT),
                changes: () => hot<void>('--c', { c: undefined }),
            } as unknown as AnnotationsStorage;
            expectObservable(annotationsEffects.sync(storage)).toBe('--h', {
                h: annotationsActions.hydrated(SNAPSHOT),
            });
        });
    });

    it('FR-016: a burst of finished gestures is written once, after the pause, with everything there is', () => {
        store.overrideSelector(selectPersistable, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('a 10ms b 10ms c', {
                a: annotationsActions.polygonMoved({ id: 'p1', vertices: POLYGON.vertices }),
                b: annotationsActions.polygonRotated({ id: 'p1', rotation: 0.3 }),
                c: annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300 }),
            });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER)
                .subscribe();
            flush();
        });
        expect(storage.save).toHaveBeenCalledTimes(1);
        expect(storage.save).toHaveBeenCalledWith(SNAPSHOT);
    });

    it('FR-016: a change waiting for the pause is written at once when the page is left', () => {
        store.overrideSelector(selectPersistable, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, expectObservable }) => {
            const actions$ = hot('a', { a: annotationsActions.polygonRemoved({ id: 'p1' }) });
            const leave$ = hot<void>('30ms l', { l: undefined });
            expectObservable(
                annotationsEffects.persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, leave$),
            ).toBe('30ms x', { x: [annotationsActions.polygonRemoved({ id: 'p1' }), SNAPSHOT] });
        });
    });

    it('FR-016: hydration and opening the viewer alone are not written back', () => {
        store.overrideSelector(selectPersistable, SNAPSHOT);
        const storage = { save: vi.fn(() => true) } as unknown as AnnotationsStorage;
        scheduler.run(({ hot, flush }) => {
            const actions$ = hot('h-o', {
                h: annotationsActions.hydrated(SNAPSHOT),
                o: annotationsActions.viewerOpened({ image: { id: 'PIA2' } }),
            });
            annotationsEffects
                .persist(actions$, store as Store, storage, DEFAULT_ANNOTATIONS_CONFIG, NEVER)
                .subscribe();
            flush();
        });
        expect(storage.save).not.toHaveBeenCalled();
    });
});
