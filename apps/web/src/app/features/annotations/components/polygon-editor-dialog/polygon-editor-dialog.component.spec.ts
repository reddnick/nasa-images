import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { By } from '@angular/platform-browser';
import { Action } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { IdGenerator } from '../../../../core/id/id-generator';
import { SearchResult } from '../../../search';
import { Polygon, Vertex } from '../../data/annotation.models';
import { annotationsActions } from '../../state/annotations.actions';
import {
    ANNOTATIONS_FEATURE_KEY,
    AnnotationsState,
    createAnnotationsReducer,
    initialAnnotationsState,
} from '../../state/annotations.reducer';
import { EditorToolbarComponent } from '../editor-toolbar/editor-toolbar.component';
import { PolygonCanvasComponent } from '../polygon-canvas/polygon-canvas.component';

import { PolygonEditorDialogComponent } from './polygon-editor-dialog.component';

const RESULT: SearchResult = {
    id: 'PIA1',
    title: 'Earthrise',
    dateCreated: '1968-12-24T00:00:00Z',
    center: 'JSC',
    thumbnailUrl: null,
    image: {
        url: 'https://images-assets.nasa.gov/image/PIA1/PIA1~medium.jpg',
        width: 400,
        height: 300,
        aspect: 400 / 300,
    },
};
const TRIANGLE: readonly Vertex[] = [
    { x: 10, y: 10 },
    { x: 100, y: 10 },
    { x: 50, y: 80 },
];
const reducer = createAnnotationsReducer(DEFAULT_ANNOTATIONS_CONFIG);
const reduce = (...actions: Action[]): AnnotationsState =>
    actions.reduce((state, action) => reducer(state, action), initialAnnotationsState);
/** Opened online: the picture comes from the network (PWA FR-010 — as before this feature). */
const OPENED = reduce(
    annotationsActions.viewerOpened({ image: { id: 'PIA1', frameWidth: 400, frameHeight: 300 } }),
    annotationsActions.viewerImageResolved({ imageId: 'PIA1', source: { kind: 'network' } }),
);
const WITH_ONE_ACTION = annotationsActions.polygonAdded({
    polygon: { id: 'p1', imageId: 'PIA1', vertices: TRIANGLE, createdAt: 1 },
});
const WITH_ONE = reducer(OPENED, WITH_ONE_ACTION);

describe('PolygonEditorDialogComponent', () => {
    let fixture: ComponentFixture<PolygonEditorDialogComponent>;
    let store: MockStore;
    let host: HTMLElement;
    let dispatched: Action[];
    let announce: ReturnType<typeof vi.fn>;

    async function render(state: AnnotationsState, result: SearchResult = RESULT, isFromPanel = false): Promise<void> {
        announce = vi.fn(() => Promise.resolve());
        await TestBed.configureTestingModule({
            imports: [PolygonEditorDialogComponent],
            providers: [
                provideMockStore({ initialState: { [ANNOTATIONS_FEATURE_KEY]: state } }),
                { provide: MAT_DIALOG_DATA, useValue: isFromPanel ? { result, isFromPanel } : { result } },
                { provide: MatDialogRef, useValue: { close: vi.fn() } },
                { provide: IdGenerator, useValue: { next: () => 'new-id' } },
                { provide: LiveAnnouncer, useValue: { announce } },
            ],
        }).compileComponents();
        store = TestBed.inject(MockStore);
        dispatched = [];
        store.scannedActions$.subscribe(action => {
            if (action.type.startsWith('[Annotations]')) dispatched.push(action);
        });
        fixture = TestBed.createComponent(PolygonEditorDialogComponent);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    const image = (): HTMLImageElement | null => host.querySelector('img');
    const canvas = (): PolygonCanvasComponent =>
        fixture.debugElement.query(By.directive(PolygonCanvasComponent)).componentInstance as PolygonCanvasComponent;
    const toolbar = (): EditorToolbarComponent =>
        fixture.debugElement.query(By.directive(EditorToolbarComponent)).componentInstance as EditorToolbarComponent;

    async function load(width = 400, height = 300): Promise<void> {
        const img = image();
        if (!img) throw new Error('no image');
        Object.defineProperty(img, 'naturalWidth', { configurable: true, value: width });
        Object.defineProperty(img, 'naturalHeight', { configurable: true, value: height });
        img.dispatchEvent(new Event('load'));
        await fixture.whenStable();
    }

    it('FR-001, FR-032: the dialog is titled with the image and offers a close control last', async () => {
        await render(OPENED);
        expect(host.querySelector('h2')?.textContent).toContain('Earthrise');
        const buttons = Array.from(host.querySelectorAll('button'));
        expect(buttons.at(-1)?.getAttribute('aria-label')).toMatch(/close/i);
        expect(buttons.at(-1)?.hasAttribute('mat-dialog-close')).toBe(true);
    });

    it("FR-002: the picture's area is reserved from its proportions, with a loading state until it arrives", async () => {
        await render(OPENED);
        expect(host.style.getPropertyValue('--image-aspect')).toBe(String(400 / 300));
        expect(host.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);
        await load();
        expect(host.querySelector('[role="status"]')).toBeNull();
    });

    it('FR-002: unknown proportions fall back to 4:3 until the picture tells', async () => {
        await render(initialAnnotationsState, {
            ...RESULT,
            image: { url: RESULT.image?.url ?? '', width: null, height: null, aspect: null },
        });
        expect(host.style.getPropertyValue('--image-aspect')).toBe(String(4 / 3));
    });

    it('FR-002 (changed 2026-12-03): preview dimensions count as known — the area is reserved at their proportions, not 4:3', async () => {
        await render(initialAnnotationsState, {
            ...RESULT,
            image: { url: RESULT.image?.url ?? '', width: null, height: null, aspect: 423 / 486 },
        });
        expect(host.style.getPropertyValue('--image-aspect')).toBe(String(423 / 486));
    });

    it("FR-002, FR-023, sync FR-007: the loaded picture's natural size is reported as the frame, with the title", async () => {
        await render(OPENED);
        await load(800, 600);
        expect(dispatched).toContainEqual(
            annotationsActions.frameMeasured({ imageId: 'PIA1', width: 800, height: 600, title: 'Earthrise' }),
        );
    });

    it('FR-003: a failed picture shows an error with Try again, which asks for it again; the polygons stay', async () => {
        await render(WITH_ONE);
        image()?.dispatchEvent(new Event('error'));
        await fixture.whenStable();
        expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/could not load/i);
        expect(fixture.debugElement.query(By.directive(PolygonCanvasComponent))).not.toBeNull();
        Array.from(host.querySelectorAll('button'))
            .find(b => /try again/i.test(b.textContent ?? ''))
            ?.click();
        await fixture.whenStable();
        expect(host.querySelector('[role="alert"]')).toBeNull();
        expect(image()?.getAttribute('src')).toContain('r=1');
        expect(dispatched.filter(a => a.type === annotationsActions.imageCleared.type)).toEqual([]);
    });

    it('FR-003: Try again builds a fresh picture on purpose, without the NG0956 re-creation warning', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            await render(WITH_ONE);
            const failed = image();
            failed?.dispatchEvent(new Event('error'));
            await fixture.whenStable();
            Array.from(host.querySelectorAll('button'))
                .find(b => /try again/i.test(b.textContent ?? ''))
                ?.click();
            await fixture.whenStable();
            expect(image()).not.toBe(failed);
            expect(warn.mock.calls.filter(args => String(args[0]).includes('NG0956'))).toEqual([]);
        } finally {
            warn.mockRestore();
        }
    });

    it('FR-007, FR-013: a closed polygon is added under a new id, for this image', async () => {
        await render(OPENED);
        await load();
        canvas().polygonDrawn.emit(TRIANGLE);
        expect(dispatched).toContainEqual(
            annotationsActions.polygonAdded({
                polygon: { id: 'new-id', imageId: 'PIA1', vertices: TRIANGLE, createdAt: expect.any(Number) as number },
            }),
        );
    });

    it('FR-013, FR-027, sync FR-006: finished moves, turns and removals reach the store, with their time', async () => {
        await render(WITH_ONE);
        await load();
        vi.spyOn(Date, 'now').mockReturnValue(5_000);
        canvas().polygonMoved.emit({ id: 'p1', vertices: TRIANGLE });
        canvas().polygonRotated.emit({ id: 'p1', rotation: 0.5 });
        canvas().polygonRemoved.emit('p1');
        vi.restoreAllMocks();
        expect(dispatched).toEqual([
            annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300, title: 'Earthrise' }),
            annotationsActions.imageLoaded({ resultId: 'PIA1', url: RESULT.image?.url ?? '' }),
            annotationsActions.polygonMoved({ id: 'p1', vertices: TRIANGLE, at: 5_000 }),
            annotationsActions.polygonRotated({ id: 'p1', rotation: 0.5, at: 5_000 }),
            annotationsActions.polygonRemoved({ id: 'p1' }),
        ]);
    });

    it('FR-027: the toolbar deletes the selected polygon, and "remove all" asks first through the store', async () => {
        await render(WITH_ONE);
        await load();
        dispatched.length = 0;
        canvas().selectedId.set('p1');
        await fixture.whenStable();
        expect(toolbar().hasSelection()).toBe(true);
        toolbar().deleteSelected.emit();
        toolbar().removeAll.emit();
        expect(dispatched).toEqual([
            annotationsActions.polygonRemoved({ id: 'p1' }),
            annotationsActions.clearRequested({ imageId: 'PIA1' }),
        ]);
        await fixture.whenStable();
        expect(toolbar().hasSelection()).toBe(false);
    });

    it('FR-007 (changed 2026-12-03): when the editor takes its hint away, the hint line shows the actions again', async () => {
        await render(OPENED);
        await load();
        canvas().hint.emit('A polygon needs at least three points');
        await fixture.whenStable();
        canvas().hint.emit(null);
        await fixture.whenStable();
        expect(toolbar().hint()).toBeNull();
    });

    it('FR-029 (changed 2026-12-07): while drawing, the hint line says what ends the draft', async () => {
        await render(OPENED);
        await load();
        canvas().draftSize.emit(2);
        await fixture.whenStable();
        expect(toolbar().hint()).toBe('Add at least 3 points · Escape discards');
        canvas().draftSize.emit(3);
        await fixture.whenStable();
        expect(toolbar().hint()).toBe('Enter or the first point finishes this polygon · Escape discards it');
        canvas().draftSize.emit(null);
        await fixture.whenStable();
        expect(toolbar().hint()).toBeNull();
    });

    it("FR-029 (changed 2026-12-07): the editor's message about a refused close wins over the drawing line", async () => {
        await render(OPENED);
        await load();
        canvas().draftSize.emit(2);
        canvas().hint.emit('A polygon needs at least three points');
        await fixture.whenStable();
        expect(toolbar().hint()).toBe('A polygon needs at least three points');
    });

    it("FR-011, FR-029: the editor's messages reach the hint line", async () => {
        await render(OPENED);
        await load();
        canvas().hint.emit('A polygon needs at least three points');
        await fixture.whenStable();
        expect(toolbar().hint()).toBe('A polygon needs at least three points');
        canvas().limitHit.emit('vertices');
        await fixture.whenStable();
        expect(toolbar().hint()).toMatch(/50 points/);
    });

    describe('the polygon limit follows the image (QA re-test 4, 2026-12-04)', () => {
        const withPolygons = (count: number): AnnotationsState =>
            Array.from({ length: count }, (_, i) => `p${i}`).reduce(
                (state, id) =>
                    reducer(
                        state,
                        annotationsActions.polygonAdded({
                            polygon: { id, imageId: 'PIA1', vertices: TRIANGLE, createdAt: 1 },
                        }),
                    ),
                OPENED,
            );
        const FULL = DEFAULT_ANNOTATIONS_CONFIG.maxPolygonsPerImage;

        it('FR-011, FR-029: an image that holds the most polygons says so as soon as it is opened', async () => {
            await render(withPolygons(FULL));
            await load();
            expect(toolbar().hint()).toMatch(/at most 20 polygons/);
        });

        it('FR-011, FR-029: the 20th polygon brings the limit text without a refused press', async () => {
            await render(withPolygons(FULL - 1));
            await load();
            expect(toolbar().hint()).toBeNull();
            store.setState({ [ANNOTATIONS_FEATURE_KEY]: withPolygons(FULL) });
            await fixture.whenStable();
            expect(toolbar().hint()).toMatch(/at most 20 polygons/);
        });

        it('FR-011, FR-029: below the limit again, after a refused press, the hint line shows the actions', async () => {
            await render(withPolygons(FULL));
            await load();
            canvas().limitHit.emit('polygons');
            await fixture.whenStable();
            store.setState({ [ANNOTATIONS_FEATURE_KEY]: withPolygons(FULL - 1) });
            await fixture.whenStable();
            expect(toolbar().hint()).toBeNull();
            store.setState({ [ANNOTATIONS_FEATURE_KEY]: OPENED });
            await fixture.whenStable();
            expect(toolbar().hint()).toBeNull();
        });
    });

    it('FR-032: a change in the number of polygons is announced, not the first count', async () => {
        await render(OPENED);
        expect(announce).not.toHaveBeenCalled();
        store.setState({ [ANNOTATIONS_FEATURE_KEY]: WITH_ONE });
        await fixture.whenStable();
        expect(announce).toHaveBeenCalledWith('1 polygon on this image');
    });

    it("FR-014: the editor shows only this image's polygons", async () => {
        const other = reducer(
            WITH_ONE,
            annotationsActions.polygonAdded({
                polygon: { id: 'x', imageId: 'OTHER', vertices: TRIANGLE, createdAt: 1 },
            }),
        );
        await render(other);
        await load();
        expect(
            canvas()
                .polygons()
                .map((p: Polygon) => p.id),
        ).toEqual(['p1']);
        expect(toolbar().count()).toBe(1);
    });

    describe('focus stays in the editor (FR-004, QA)', () => {
        const surface = (): HTMLCanvasElement | null => host.querySelector('app-polygon-canvas canvas');

        it('after "Delete selected" the drawing area has the focus', async () => {
            await render(WITH_ONE);
            await load();
            canvas().selectedId.set('p1');
            await fixture.whenStable();
            toolbar().deleteSelected.emit();
            await fixture.whenStable();
            expect(document.activeElement).toBe(surface());
        });

        it('after a confirmed "Remove all" the drawing area has the focus, once the image is empty', async () => {
            await render(WITH_ONE);
            await load();
            toolbar().removeAll.emit();
            store.setState({ [ANNOTATIONS_FEATURE_KEY]: OPENED });
            await fixture.whenStable();
            expect(document.activeElement).toBe(surface());
        });

        it('after "Try again" the drawing area has the focus', async () => {
            await render(WITH_ONE);
            image()?.dispatchEvent(new Event('error'));
            await fixture.whenStable();
            Array.from(host.querySelectorAll('button'))
                .find(b => /try again/i.test(b.textContent ?? ''))
                ?.click();
            await fixture.whenStable();
            expect(document.activeElement).toBe(surface());
        });
    });

    it('sync FR-010: a gesture on the canvas holds incoming changes back until it ends', async () => {
        await render(WITH_ONE);
        await load();
        dispatched = [];
        canvas().interactionChanged.emit(true);
        canvas().interactionChanged.emit(false);
        expect(dispatched).toEqual([
            annotationsActions.gestureChanged({ active: true }),
            annotationsActions.gestureChanged({ active: false }),
        ]);
    });

    it('sync FR-010: closing the editor in the middle of a gesture releases the gate', async () => {
        await render(WITH_ONE);
        await load();
        canvas().interactionChanged.emit(true);
        dispatched = [];
        fixture.destroy();
        expect(dispatched).toEqual([annotationsActions.gestureChanged({ active: false })]);
    });

    it('sync FR-010: closing the editor without a gesture dispatches nothing', async () => {
        await render(WITH_ONE);
        await load();
        dispatched = [];
        fixture.destroy();
        expect(dispatched).toEqual([]);
    });

    describe('PWA: the picture offline', () => {
        const opened = (
            source: Parameters<typeof annotationsActions.viewerImageResolved>[0]['source'] | null,
        ): AnnotationsState =>
            source === null
                ? reduce(annotationsActions.viewerOpened({ image: { id: 'PIA1', frameWidth: 400, frameHeight: 300 } }))
                : reduce(
                      annotationsActions.viewerOpened({ image: { id: 'PIA1', frameWidth: 400, frameHeight: 300 } }),
                      annotationsActions.viewerImageResolved({ imageId: 'PIA1', source }),
                  );

        it('FR-006: while the source is being found, the picture is loading and nothing is requested', async () => {
            await render(opened(null));
            expect(image()).toBeNull();
            expect(host.querySelector('[role="status"]')?.textContent).toMatch(/loading/i);
        });

        it('FR-006: a saved picture is shown from its object URL, polygons over it, and is not saved again', async () => {
            await render(reducer(opened({ kind: 'saved', src: 'blob:saved-1' }), WITH_ONE_ACTION));
            expect(image()?.getAttribute('src')).toBe('blob:saved-1');
            await load();
            expect(dispatched.map(action => action.type)).toContain(annotationsActions.frameMeasured.type);
            expect(dispatched.map(action => action.type)).not.toContain(annotationsActions.imageLoaded.type);
            expect(canvas().polygons()).toHaveLength(1);
        });

        it("FR-011: a picture loaded from the network is reported with the result's URL, for saving", async () => {
            await render(OPENED);
            await load();
            expect(dispatched).toContainEqual(
                annotationsActions.imageLoaded({
                    resultId: 'PIA1',
                    url: 'https://images-assets.nasa.gov/image/PIA1/PIA1~medium.jpg',
                }),
            );
        });

        it('FR-012, User Story 2 scenario 5: an image not saved says it is not available offline, offers Try again, keeps its polygons', async () => {
            await render(reducer(opened({ kind: 'unavailable' }), WITH_ONE_ACTION));
            expect(image()).toBeNull();
            const alert = host.querySelector('[role="alert"]');
            expect(alert?.textContent).toContain('This image is not available offline');
            expect(canvas().polygons()).toHaveLength(1);

            const retry = Array.from(alert?.querySelectorAll('button') ?? []).find(button =>
                /try again/i.test(button.textContent ?? ''),
            );
            retry?.click();
            await fixture.whenStable();
            expect(dispatched).toContainEqual(annotationsActions.viewerRetried({ imageId: 'PIA1' }));
            expect(image()).toBeNull();
        });
    });
    describe('annotated-images: a viewer opened from the images panel', () => {
        const LOOKED_UP = {
            url: 'https://images-assets.nasa.gov/image/PIA1/PIA1~large.jpg',
            width: 800,
            height: 600,
            aspect: 800 / 600,
        };
        /** What `openChosenImage` hands the viewer when no lookup had found the image yet. */
        const standIn = (title = ''): SearchResult => ({
            id: 'PIA1',
            title,
            dateCreated: '',
            center: null,
            thumbnailUrl: null,
            image: null,
        });
        const fromPanel = (
            source: Parameters<typeof annotationsActions.viewerImageResolved>[0]['source'],
            title?: string,
        ): AnnotationsState =>
            reduce(
                annotationsActions.viewerOpened({
                    image: { id: 'PIA1', frameWidth: 400, frameHeight: 300, ...(title === undefined ? {} : { title }) },
                    isFromPanel: true,
                }),
                WITH_ONE_ACTION,
                annotationsActions.viewerImageResolved({ imageId: 'PIA1', source }),
            );

        it('FR-012: the picture comes from the lookup, over the stored frame, and is reported for saving with its URL', async () => {
            await render(fromPanel({ kind: 'network', image: LOOKED_UP }, 'Earthrise'), standIn('Earthrise'), true);
            expect(host.style.getPropertyValue('--image-aspect')).toBe(String(400 / 300));
            expect(image()?.getAttribute('src')).toBe(LOOKED_UP.url);
            expect(canvas().polygons()).toHaveLength(1);
            await load(800, 600);
            expect(dispatched).toContainEqual(annotationsActions.imageLoaded({ resultId: 'PIA1', url: LOOKED_UP.url }));
        });

        it('FR-016: an image the library no longer has shows the error with Try again, which looks it up again; polygons stay', async () => {
            await render(fromPanel({ kind: 'network' }, 'Earthrise'), standIn('Earthrise'), true);
            expect(image()).toBeNull();
            const alert = host.querySelector('[role="alert"]');
            expect(alert?.textContent).toMatch(/could not load/i);
            expect(canvas().polygons()).toHaveLength(1);
            Array.from(alert?.querySelectorAll('button') ?? [])
                .find(button => /try again/i.test(button.textContent ?? ''))
                ?.click();
            await fixture.whenStable();
            expect(dispatched).toContainEqual(annotationsActions.viewerRetried({ imageId: 'PIA1' }));
        });

        it('FR-008: an image without a title is titled "Untitled image", and never stores that as its title', async () => {
            await render(fromPanel({ kind: 'network', image: LOOKED_UP }), standIn(), true);
            expect(host.querySelector('h2')?.textContent?.trim()).toBe('Untitled image');
            expect(image()?.getAttribute('alt')).toBe('Untitled image');
            await load(400, 300);
            expect(dispatched).toContainEqual(
                annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300 }),
            );
        });

        it('QA 2026-12-07 BUG 2: a whitespace-only stored title reads "Untitled image"', async () => {
            await render(fromPanel({ kind: 'network', image: LOOKED_UP }, '   '), standIn('   '), true);
            expect(host.querySelector('h2')?.textContent?.trim()).toBe('Untitled image');
        });

        it('FR-008, D2: a title the library gives while the viewer is open replaces "Untitled image" at once', async () => {
            await render(fromPanel({ kind: 'network', image: LOOKED_UP }), standIn(), true);
            store.setState({
                [ANNOTATIONS_FEATURE_KEY]: reducer(
                    fromPanel({ kind: 'network', image: LOOKED_UP }),
                    annotationsActions.frameMeasured({ imageId: 'PIA1', width: 400, height: 300, title: 'Moon' }),
                ),
            });
            await fixture.whenStable();
            expect(host.querySelector('h2')?.textContent?.trim()).toBe('Moon');
        });
    });
});
