import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Suggestion } from '../../data/history.models';

import { SuggestionComponent } from './suggestion.component';

const SUGGESTION: Suggestion = {
    phrase: 'moon landing',
    segments: [
        { text: 'mo', matched: true },
        { text: 'on ', matched: false },
        { text: 'land', matched: true },
        { text: 'ing', matched: false },
    ],
    weight: 3,
};

describe('SuggestionComponent', () => {
    let fixture: ComponentFixture<SuggestionComponent>;
    let host: HTMLElement;

    beforeEach(async () => {
        await TestBed.configureTestingModule({ imports: [SuggestionComponent] }).compileComponents();
        fixture = TestBed.createComponent(SuggestionComponent);
        fixture.componentRef.setInput('suggestion', SUGGESTION);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    });

    it('FR-013: renders the phrase with the matched parts highlighted, nothing else', () => {
        const marks = Array.from(host.querySelectorAll('mark')).map(m => m.textContent);
        expect(marks).toEqual(['mo', 'land']);
        expect(host.querySelector('[data-testid="phrase"]')?.textContent).toBe('moon landing');
        expect(host.querySelector('[innerHTML]')).toBeNull();
    });

    it('FR-019: the remove control is a pointer path — named on hover, not a focusable control inside the option', () => {
        const remove = host.querySelector<HTMLElement>('[data-testid="remove"]');
        expect(remove?.title).toBe("Remove 'moon landing' from history");
        expect(remove?.getAttribute('aria-hidden')).toBe('true');
        expect(host.querySelector('button, a, [tabindex]')).toBeNull();
    });

    it('FR-019: removing emits without letting the click pick the option', () => {
        const removed = vi.fn();
        fixture.componentInstance.removed.subscribe(removed);
        const bubbled = vi.fn();
        host.parentElement?.addEventListener('click', bubbled);
        host.querySelector<HTMLElement>('[data-testid="remove"] svg')?.dispatchEvent(
            new MouseEvent('click', { bubbles: true, cancelable: true }),
        );
        expect(removed).toHaveBeenCalledTimes(1);
        expect(bubbled).not.toHaveBeenCalled();
    });

    it('QA BUG-2 (FR-015, FR-016): pressing the remove control keeps the focus in the search field', () => {
        const onRemove = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        host.querySelector<HTMLElement>('[data-testid="remove"] svg')?.dispatchEvent(onRemove);
        expect(onRemove.defaultPrevented).toBe(true);

        const onPhrase = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
        host.querySelector<HTMLElement>('[data-testid="phrase"]')?.dispatchEvent(onPhrase);
        expect(onPhrase.defaultPrevented).toBe(false);
    });

    it('FR-014: a click on the phrase itself is left to the option', () => {
        const removed = vi.fn();
        fixture.componentInstance.removed.subscribe(removed);
        const bubbled = vi.fn();
        host.parentElement?.addEventListener('click', bubbled);
        host.querySelector<HTMLElement>('[data-testid="phrase"]')?.click();
        expect(removed).not.toHaveBeenCalled();
        expect(bubbled).toHaveBeenCalledTimes(1);
    });
});
