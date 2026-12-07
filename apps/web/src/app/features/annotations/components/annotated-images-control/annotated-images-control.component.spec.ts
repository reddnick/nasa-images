import { LiveAnnouncer } from '@angular/cdk/a11y';
import { OverlayContainer } from '@angular/cdk/overlay';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Action, ActionsSubject, provideStore, Store } from '@ngrx/store';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../../core/config/annotations-config.token';
import { WHEN_IDLE } from '../../../../core/lifecycle/when-idle.token';
import { AnnotatedImage, Polygon } from '../../data/annotation.models';
import { annotationsActions } from '../../state/annotations.actions';
import { ANNOTATIONS_FEATURE_KEY, createAnnotationsReducer } from '../../state/annotations.reducer';
import { AnnotatedImagesPanelComponent } from '../annotated-images-panel/annotated-images-panel.component';

import { AnnotatedImagesControlComponent } from './annotated-images-control.component';

@Component({
    imports: [AnnotatedImagesControlComponent],
    template: '<div data-search-row><input aria-label="Search phrase" /><app-annotated-images-control /></div>',
})
class RowComponent {}

const reducer = createAnnotationsReducer(DEFAULT_ANNOTATIONS_CONFIG);
const image = (id: string): AnnotatedImage => ({ id, frameWidth: 400, frameHeight: 300, title: `Image ${id}` });
const polygon = (id: string, imageId: string): Polygon => ({
    id,
    imageId,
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
});
/** The device's annotated images are known: one polygon on each of `ids`. */
const hydrated = (...ids: string[]): Action =>
    annotationsActions.hydrated({ images: ids.map(image), polygons: ids.map(id => polygon(`p-${id}`, id)) });
const OPEN = annotationsActions.imagesPanelToggled({ open: true });
const CLOSE = annotationsActions.imagesPanelToggled({ open: false });

describe('AnnotatedImagesControlComponent', () => {
    let fixture: ComponentFixture<RowComponent>;
    let store: Store;
    let dispatched: Action[];
    let announce: ReturnType<typeof vi.fn<(text: string) => Promise<void>>>;
    let host: HTMLElement;

    /** The real reducer, so the store answers the control as in the app; `actions` set the scene first. */
    async function render(...actions: Action[]): Promise<void> {
        announce = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
        await TestBed.configureTestingModule({
            imports: [RowComponent],
            providers: [
                provideStore({ [ANNOTATIONS_FEATURE_KEY]: reducer }),
                { provide: LiveAnnouncer, useValue: { announce } },
            ],
        }).compileComponents();
        store = TestBed.inject(Store);
        for (const action of actions) store.dispatch(action);
        fixture = TestBed.createComponent(RowComponent);
        host = fixture.nativeElement as HTMLElement;
        await settle();
        dispatched = [];
        TestBed.inject(ActionsSubject).subscribe(action => {
            // The panel's lookups request is checked on its own.
            if (action.type.startsWith('[Annotations]') && action.type !== annotationsActions.imagesVisible.type) {
                dispatched.push(action);
            }
        });
        dispatched = [];
    }

    async function settle(): Promise<void> {
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
        await fixture.whenStable();
    }

    async function dispatch(...actions: Action[]): Promise<void> {
        for (const action of actions) store.dispatch(action);
        await settle();
    }

    const button = (): HTMLButtonElement | null =>
        host.querySelector<HTMLButtonElement>('button[aria-label="Images with polygons"]');
    const panel = (): AnnotatedImagesPanelComponent | null =>
        (fixture.debugElement.query(By.directive(AnnotatedImagesPanelComponent))?.componentInstance as
            AnnotatedImagesPanelComponent | undefined) ?? null;

    afterEach(() => TestBed.inject(OverlayContainer).ngOnDestroy());

    it('FR-001, FR-003: one button named "Images with polygons", collapsed, with no count — with or without images', async () => {
        await render();
        expect(button()?.getAttribute('aria-expanded')).toBe('false');
        expect(button()?.hasAttribute('aria-controls')).toBe(false);
        expect(button()?.disabled).toBe(false);
        expect(button()?.textContent?.trim()).toBe('');
        await dispatch(hydrated('A', 'B'));
        expect(button()?.textContent?.trim()).toBe('');
    });

    it('FR-025: the panel code is not loaded or drawn until the control is first used', async () => {
        await render(hydrated('A'));
        expect(panel()).toBeNull();
        button()?.click();
        await settle();
        expect(dispatched).toEqual([OPEN]);
        expect(panel()?.open()).toBe(true);
    });

    it('FR-025: the panel code is prefetched at the first idle period once the control is drawn; leaving cancels it', async () => {
        const cancel = vi.fn();
        const whenIdle = vi.fn<(task: () => void) => () => void>(() => cancel);
        TestBed.overrideProvider(WHEN_IDLE, { useValue: whenIdle });
        await render(hydrated('A'));
        expect(whenIdle).toHaveBeenCalledTimes(1);
        fixture.destroy();
        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it('FR-025: a press made before the app took over, replayed by hydration afterwards, opens nothing', async () => {
        const early = new MouseEvent('click', { bubbles: true, cancelable: true });
        await new Promise(resolve => setTimeout(resolve, 5));
        await render(hydrated('A'));
        button()?.dispatchEvent(early);
        await settle();
        expect(dispatched).toEqual([]);
        expect(panel()).toBeNull();
        button()?.click();
        await settle();
        expect(dispatched).toEqual([OPEN]);
    });

    it('FR-001, FR-004, FR-021: open, the button says so and names its panel; activated again, it closes and keeps the focus', async () => {
        await render(hydrated('A'));
        button()?.click();
        await settle();
        expect(button()?.getAttribute('aria-expanded')).toBe('true');
        expect(button()?.getAttribute('aria-controls')).toBe('annotated-images-panel');
        button()?.click();
        await settle();
        expect(dispatched).toEqual([OPEN, CLOSE]);
        expect(button()?.getAttribute('aria-expanded')).toBe('false');
        expect(document.activeElement).toBe(button());
    });

    it('FR-004: while open, pressing the button does not take the focus out of the panel first', async () => {
        await render(hydrated('A'), OPEN);
        const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        button()?.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        await dispatch(CLOSE);
        const closedPress = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        button()?.dispatchEvent(closedPress);
        expect(closedPress.defaultPrevented).toBe(false);
    });

    it('QA 2026-12-07 BUG 4: the panel knows when the viewer is open over it', async () => {
        await render(hydrated('A'), OPEN);
        expect(panel()?.viewerOpen()).toBe(false);
        await dispatch(annotationsActions.viewerOpened({ image: image('A'), isFromPanel: true }));
        expect(panel()?.viewerOpen()).toBe(true);
    });

    it("FR-005: the panel drops down from the search field's row", async () => {
        await render(hydrated('A'));
        button()?.click();
        await settle();
        expect(panel()?.origin()).toBe(host.querySelector('[data-search-row]'));
    });

    it("FR-004, FR-012, FR-010: the panel's events reach the store; Escape's close gives the focus back", async () => {
        await render(hydrated('A'), OPEN);
        const visible: Action[] = [];
        TestBed.inject(ActionsSubject).subscribe(action => {
            if (action.type === annotationsActions.imagesVisible.type) visible.push(action);
        });
        panel()?.chosen.emit('A');
        panel()?.visibleIdsChange.emit(['A']);
        panel()?.closed.emit({ refocus: true });
        await settle();
        expect(dispatched).toEqual([annotationsActions.annotatedImageChosen({ imageId: 'A' }), CLOSE]);
        expect(visible).toContainEqual(annotationsActions.imagesVisible({ ids: ['A'] }));
        expect(document.activeElement).toBe(button());
    });

    it('FR-004: a close the panel asks for once is dispatched once, even if the focus leaving it asks again', async () => {
        await render(hydrated('A'), OPEN);
        panel()?.closed.emit({ refocus: true });
        panel()?.closed.emit({ refocus: false });
        await settle();
        expect(dispatched).toEqual([CLOSE]);
    });

    it('FR-021: on opening, the number of images is said once; while open, each change once', async () => {
        await render(hydrated('A', 'B'));
        await dispatch(OPEN);
        expect(announce.mock.calls.map(([text]) => text)).toEqual(['2 images with polygons']);
        await dispatch(annotationsActions.gestureChanged({ active: true }));
        expect(announce).toHaveBeenCalledTimes(1);
        await dispatch(hydrated('A'));
        await dispatch(hydrated());
        expect(announce.mock.calls.map(([text]) => text)).toEqual([
            '2 images with polygons',
            '1 image with polygons',
            'No images with polygons yet',
        ]);
    });

    it('FR-009, FR-021: while loading nothing is said; the number is said once it is known', async () => {
        await render(OPEN);
        expect(announce).not.toHaveBeenCalled();
        await dispatch(hydrated('A'));
        expect(announce.mock.calls.map(([text]) => text)).toEqual(['1 image with polygons']);
    });

    it('FR-011: when the last image goes while the panel is open, the focus goes to the control', async () => {
        await render(hydrated('A'), OPEN);
        expect(document.activeElement?.getAttribute('role')).toBe('listbox');
        await dispatch(annotationsActions.polygonRemoved({ id: 'p-A' }));
        expect(document.activeElement).toBe(button());
        // Moved by the rule, not by the user: the panel stays open on its empty state.
        expect(button()?.getAttribute('aria-expanded')).toBe('true');
        expect(dispatched).toEqual([annotationsActions.polygonRemoved({ id: 'p-A' })]);
    });

    it('FR-011, FR-015: …but not while the viewer is open over the panel — once it closes', async () => {
        await render(hydrated('A'), OPEN, annotationsActions.viewerOpened({ image: image('A') }));
        await dispatch(annotationsActions.polygonRemoved({ id: 'p-A' }));
        expect(document.activeElement).not.toBe(button());
        await dispatch(annotationsActions.viewerClosed());
        expect(document.activeElement).toBe(button());
    });

    it('the panel is closed when the search page goes away, so it does not reopen on the way back', async () => {
        await render(hydrated('A'), OPEN);
        fixture.destroy();
        expect(dispatched).toEqual([CLOSE]);
    });
});
