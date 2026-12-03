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

    it('FR-019: the remove control is named for assistive technology and stays out of the Tab order', () => {
        const button = host.querySelector('button');
        expect(button?.getAttribute('aria-label')).toBe("Remove 'moon landing' from history");
        expect(button?.getAttribute('tabindex')).toBe('-1');
        expect(button?.type).toBe('button');
    });

    it('FR-019: removing emits without letting the click pick the option', () => {
        const removed = vi.fn();
        fixture.componentInstance.removed.subscribe(removed);
        const bubbled = vi.fn();
        host.addEventListener('click', bubbled);
        host.querySelector('button')?.click();
        expect(removed).toHaveBeenCalledTimes(1);
        expect(bubbled).not.toHaveBeenCalled();
    });
});
