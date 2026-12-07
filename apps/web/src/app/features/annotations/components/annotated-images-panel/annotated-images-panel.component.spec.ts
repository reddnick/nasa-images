import { OverlayContainer } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AnnotatedImageItem, ImagesPanelView } from '../../data/annotated-images.models';

import { AnnotatedImagesPanelComponent, PanelClose } from './annotated-images-panel.component';

const item = (n: number): AnnotatedImageItem => ({
    id: `img-${n}`,
    title: `Image ${n}`,
    polygonCount: 1,
    changedAt: 1_000 - n,
    thumbnailUrl: null,
    savedThumbnail: null,
    needsConnection: false,
});
const ready = (count: number): ImagesPanelView => ({
    status: 'ready',
    items: Array.from({ length: count }, (_, n) => item(n)),
});

describe('AnnotatedImagesPanelComponent', () => {
    let fixture: ComponentFixture<AnnotatedImagesPanelComponent>;
    let origin: HTMLElement;
    let outside: HTMLButtonElement;
    let chosen: string[];
    let closed: PanelClose[];
    let visible: (readonly string[])[];

    async function render(view: ImagesPanelView, open = true): Promise<void> {
        fixture = TestBed.createComponent(AnnotatedImagesPanelComponent);
        chosen = [];
        closed = [];
        visible = [];
        fixture.componentInstance.chosen.subscribe(id => chosen.push(id));
        fixture.componentInstance.closed.subscribe(event => closed.push(event));
        fixture.componentInstance.visibleIdsChange.subscribe(ids => visible.push(ids));
        fixture.componentRef.setInput('origin', origin);
        fixture.componentRef.setInput('width', 320);
        fixture.componentRef.setInput('view', view);
        fixture.componentRef.setInput('open', open);
        await settle();
    }

    async function settle(): Promise<void> {
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
        await fixture.whenStable();
    }

    async function set(name: string, value: unknown): Promise<void> {
        fixture.componentRef.setInput(name, value);
        await settle();
    }

    const panel = (): HTMLElement | null => document.querySelector('[data-annotated-images-panel]');
    const listbox = (): HTMLElement | null =>
        document.querySelector('[role="listbox"][aria-label="Images with polygons"]');
    const options = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
    const activeId = (): string | null => listbox()?.getAttribute('aria-activedescendant') ?? null;
    async function key(name: string, target: HTMLElement | null = listbox()): Promise<KeyboardEvent> {
        const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        target?.dispatchEvent(event);
        await settle();
        return event;
    }

    beforeEach(async () => {
        origin = document.createElement('div');
        outside = document.createElement('button');
        document.body.append(origin, outside);
        await TestBed.configureTestingModule({ imports: [AnnotatedImagesPanelComponent] }).compileComponents();
    });

    afterEach(() => {
        origin.remove();
        outside.remove();
        TestBed.inject(OverlayContainer).ngOnDestroy();
    });

    it('FR-005: nothing is shown while closed; open, the panel lies in an overlay pane under the row, as wide as asked', async () => {
        await render(ready(3), false);
        expect(panel()).toBeNull();
        await set('open', true);
        const pane = panel()?.closest<HTMLElement>('.cdk-overlay-pane');
        expect(pane).not.toBeNull();
        expect(pane?.style.width).toBe('320px');
    });

    it('FR-009, FR-020: loading says so, with focus on the message', async () => {
        await render({ status: 'loading' });
        const message = document.querySelector<HTMLElement>('[data-panel-message]');
        expect(message?.textContent).toMatch(/loading images/i);
        expect(message?.getAttribute('role')).toBe('status');
        expect(document.activeElement).toBe(message);
        expect(listbox()).toBeNull();
    });

    it('FR-009, FR-020: empty says there are none yet and where polygons are drawn, with focus on the message', async () => {
        await render({ status: 'empty' });
        const message = document.querySelector<HTMLElement>('[data-panel-message]');
        expect(message?.textContent).toContain('No images with polygons yet');
        expect(message?.textContent).toContain('Polygons are drawn in an image opened from the results.');
        expect(document.activeElement).toBe(message);
    });

    it('FR-020, FR-021: the list is a labelled listbox, focused on opening with its first item active', async () => {
        await render(ready(3));
        expect(document.activeElement).toBe(listbox());
        expect(activeId()).toBe('annotated-image-img-0');
        expect(options()[0]?.getAttribute('aria-selected')).toBe('true');
    });

    it('FR-009: the list arrives while the panel is open — focus moves from the message to the list', async () => {
        await render({ status: 'loading' });
        await set('view', ready(2));
        expect(document.activeElement).toBe(listbox());
        expect(activeId()).toBe('annotated-image-img-0');
    });

    it('FR-020: Arrow Down / Up move between items, Home and End to the first and last', async () => {
        await render(ready(4));
        await key('ArrowDown');
        expect(activeId()).toBe('annotated-image-img-1');
        await key('End');
        expect(activeId()).toBe('annotated-image-img-3');
        await key('ArrowDown');
        expect(activeId()).toBe('annotated-image-img-3');
        await key('Home');
        expect(activeId()).toBe('annotated-image-img-0');
        await key('ArrowUp');
        expect(activeId()).toBe('annotated-image-img-0');
    });

    it('FR-012, FR-020: Enter or Space opens the focused image; a click opens the clicked one and makes it active', async () => {
        await render(ready(3));
        await key('ArrowDown');
        expect((await key('Enter')).defaultPrevented).toBe(true);
        await key(' ');
        options()[2]?.click();
        await settle();
        expect(chosen).toEqual(['img-1', 'img-1', 'img-2']);
        expect(activeId()).toBe('annotated-image-img-2');
    });

    it('FR-004, FR-020: Escape closes and asks for the focus back on the control', async () => {
        await render(ready(2));
        await key('Escape');
        expect(closed).toEqual([{ refocus: true }]);
    });

    it('FR-004, FR-020: Escape on the message closes the panel too', async () => {
        await render({ status: 'empty' });
        await key('Escape', document.querySelector<HTMLElement>('[data-panel-message]'));
        expect(closed).toEqual([{ refocus: true }]);
    });

    it("QA 2026-12-07 BUG 4: while the viewer opened from it is open, Escape is the viewer's — the panel stays", async () => {
        await render(ready(2));
        await set('viewerOpen', true);
        await key('Escape');
        await key('ArrowDown');
        expect(closed).toEqual([]);
        expect(activeId()).toBe('annotated-image-img-0');
        await set('viewerOpen', false);
        await key('Escape');
        expect(closed).toEqual([{ refocus: true }]);
    });

    it('FR-020: focus leaving the panel closes it, without taking the focus back; moving inside it does not', async () => {
        await render(ready(2));
        listbox()?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: panel() }));
        expect(closed).toEqual([]);
        listbox()?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
        expect(closed).toEqual([{ refocus: false }]);
    });

    it('FR-015: focus going into the viewer opened from the panel does not close it; once it is back, leaving does', async () => {
        await render(ready(2));
        await key('Enter');
        listbox()?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
        expect(closed).toEqual([]);
        listbox()?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        listbox()?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
        expect(closed).toEqual([{ refocus: false }]);
    });

    it('FR-011: when the focused item leaves the list, the next one takes its place; the last one, the previous', async () => {
        await render(ready(4));
        await key('ArrowDown');
        await set('view', { status: 'ready', items: [item(0), item(2), item(3)] });
        expect(activeId()).toBe('annotated-image-img-2');
        await key('End');
        await set('view', { status: 'ready', items: [item(0), item(2)] });
        expect(activeId()).toBe('annotated-image-img-2');
    });

    it('FR-011: the focused item stays focused when another changes place (a change from another device)', async () => {
        await render(ready(3));
        await key('ArrowDown');
        await set('view', { status: 'ready', items: [item(1), item(0), item(2)] });
        expect(activeId()).toBe('annotated-image-img-1');
    });

    it('FR-010: 500 images render a bounded window, and the visible ids are told for their lookups', async () => {
        await render(ready(500));
        const rendered = options().length;
        expect(rendered).toBeGreaterThan(0);
        expect(rendered).toBeLessThan(40);
        const last = visible.at(-1) ?? [];
        expect(last.length).toBe(rendered);
        expect(last[0]).toBe('img-0');
    });

    it('FR-019: offline, items show the placeholder that needs a connection', async () => {
        await render(ready(1));
        await set('offline', true);
        expect(document.querySelector('[data-testid="thumbnail-placeholder"]')?.getAttribute('title')).toBe(
            'Needs a connection',
        );
    });
});
