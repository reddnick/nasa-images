import { ComponentFixture, TestBed } from '@angular/core/testing';

import { EditorToolbarComponent } from './editor-toolbar.component';

describe('EditorToolbarComponent', () => {
    let fixture: ComponentFixture<EditorToolbarComponent>;
    let host: HTMLElement;

    async function render(inputs: {
        count?: number;
        angle?: number | null;
        hint?: string | null;
        hasSelection?: boolean;
    }): Promise<void> {
        await TestBed.configureTestingModule({ imports: [EditorToolbarComponent] }).compileComponents();
        fixture = TestBed.createComponent(EditorToolbarComponent);
        fixture.componentRef.setInput('count', inputs.count ?? 0);
        fixture.componentRef.setInput('angle', inputs.angle ?? null);
        fixture.componentRef.setInput('hint', inputs.hint ?? null);
        fixture.componentRef.setInput('hasSelection', inputs.hasSelection ?? false);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    const button = (name: RegExp): HTMLButtonElement | undefined =>
        Array.from(host.querySelectorAll('button')).find(b => name.test(b.textContent ?? ''));

    it('FR-029 (e2e finding): the hint takes a whole line on a narrow screen instead of being squeezed', async () => {
        await render({});
        expect(host.querySelector('[data-testid="hint"]')?.className).toContain('basis-full');
    });

    it('QA re-test BUG-2 (FR-029): the hint names every action — add points, close, move, rotate, delete', async () => {
        await render({});
        const hint = host.querySelector('[data-testid="hint"]')?.textContent ?? '';
        for (const action of [/add points/i, /finishes the polygon/i, /drag to move/i, /rotate/i, /delete/i])
            expect(hint).toMatch(action);
    });

    it('FR-029 (changed 2026-12-07): the hint names every way to finish a polygon and that it is saved at once', async () => {
        await render({});
        const hint = host.querySelector('[data-testid="hint"]')?.textContent ?? '';
        for (const way of [/enter/i, /double-click/i, /first point/i, /saved at once/i]) expect(hint).toMatch(way);
    });

    it('FR-029: a short hint of the actions shows by default; a message from the editor replaces it', async () => {
        await render({});
        expect(host.querySelector('[data-testid="hint"]')?.textContent).toMatch(/click.*point/i);
        fixture.componentRef.setInput('hint', 'A polygon needs at least three points');
        await fixture.whenStable();
        expect(host.querySelector('[data-testid="hint"]')?.textContent).toContain('at least three points');
    });

    it('FR-011, FR-029: the number of polygons is shown, singular and plural', async () => {
        await render({ count: 1 });
        expect(host.querySelector('[data-testid="count"]')?.textContent?.trim()).toBe('1 polygon');
        fixture.componentRef.setInput('count', 3);
        await fixture.whenStable();
        expect(host.querySelector('[data-testid="count"]')?.textContent?.trim()).toBe('3 polygons');
    });

    it('FR-021: the angle of the selected polygon is shown in whole degrees, live for assistive technology', async () => {
        await render({ angle: 44.6, hasSelection: true });
        const angle = host.querySelector('[data-testid="angle"]');
        expect(angle?.textContent?.trim()).toBe('45°');
        expect(angle?.getAttribute('aria-live')).toBe('polite');
        fixture.componentRef.setInput('angle', null);
        await fixture.whenStable();
        // The slot stays, empty, so a selection never changes the toolbar's height (e2e finding, Pixel 7).
        expect(host.querySelector('[data-testid="angle"]')?.textContent?.trim()).toBe('');
    });

    it('FR-027: delete works only with a selection, remove all only with polygons; each reports its intent', async () => {
        await render({ count: 0, hasSelection: false });
        expect(button(/delete/i)?.disabled).toBe(true);
        expect(button(/remove all/i)?.disabled).toBe(true);

        fixture.componentRef.setInput('count', 2);
        fixture.componentRef.setInput('hasSelection', true);
        await fixture.whenStable();
        const deleted = vi.fn();
        const cleared = vi.fn();
        fixture.componentInstance.deleteSelected.subscribe(deleted);
        fixture.componentInstance.removeAll.subscribe(cleared);
        button(/delete/i)?.click();
        button(/remove all/i)?.click();
        expect(deleted).toHaveBeenCalledTimes(1);
        expect(cleared).toHaveBeenCalledTimes(1);
        expect(button(/delete/i)?.type).toBe('button');
    });
});
