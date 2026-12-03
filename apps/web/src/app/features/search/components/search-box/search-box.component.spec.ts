import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SearchBoxComponent } from './search-box.component';

describe('SearchBoxComponent', () => {
    let fixture: ComponentFixture<SearchBoxComponent>;
    let field: HTMLInputElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [SearchBoxComponent] }).compileComponents();
        fixture = TestBed.createComponent(SearchBoxComponent);
        fixture.componentRef.setInput('maxLength', 20);
        await fixture.whenStable();
        const input = (fixture.nativeElement as HTMLElement).querySelector('input');
        if (!input) throw new Error('no input rendered');
        field = input;
    });

    it('FR-001: every keystroke reports the raw text — there is no button and no Enter to press', () => {
        const changes: string[] = [];
        fixture.componentInstance.value.subscribe((value: string) => changes.push(value));
        for (const text of ['m', 'mo', 'moo']) {
            field.value = text;
            field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        expect(changes).toEqual(['m', 'mo', 'moo']);
    });

    it('FR-004: the field refuses more than the maximum length', () => {
        expect(field.getAttribute('maxlength')).toBe('20');
    });

    it('FR-001: the field has focus as soon as the page shows', () => {
        expect(document.activeElement).toBe(field);
    });

    it('FR-024: Arrow Down hands over to the results and does not move the caret', () => {
        const handed = vi.fn();
        fixture.componentInstance.arrowDown.subscribe(handed);
        const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
        field.dispatchEvent(event);
        expect(handed).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
    });

    it('FR-024: other keys are left alone', () => {
        const handed = vi.fn();
        fixture.componentInstance.arrowDown.subscribe(handed);
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        expect(handed).not.toHaveBeenCalled();
    });

    it('FR-027: the field is named for assistive technology and never autocompletes from the browser', () => {
        expect(field.getAttribute('aria-label')).toMatch(/search/i);
        expect(field.getAttribute('autocomplete')).toBe('off');
        expect(field.type).toBe('search');
    });

    it('FR-004: reaching the maximum length shows why the field stops, tied to the field for assistive technology', async () => {
        expect((fixture.nativeElement as HTMLElement).textContent).not.toMatch(/limited to/i);
        field.value = 'x'.repeat(20);
        field.dispatchEvent(new Event('input', { bubbles: true }));
        await fixture.whenStable();
        const hint = (fixture.nativeElement as HTMLElement).querySelector('mat-hint');
        expect(hint?.textContent).toMatch(/limited to 20 characters/i);
        expect(field.getAttribute('aria-describedby')).toContain(hint?.id ?? 'missing');
    });

    it('FR-014 (history): a value set from outside shows in the field without emitting a change', async () => {
        const changes: string[] = [];
        fixture.componentInstance.value.subscribe((value: string) => changes.push(value));
        fixture.componentRef.setInput('value', 'mars rover');
        await fixture.whenStable();
        expect(field.value).toBe('mars rover');
        expect(changes).toEqual([]);
    });
});
