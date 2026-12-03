import { LiveAnnouncer } from '@angular/cdk/a11y';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';

import { AppLogger } from '../../../../core/logging/app-logger';
import { Suggestion } from '../../data/history.models';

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
        const event = new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true, cancelable: true });
        field.dispatchEvent(event);
        expect(handed).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
    });

    it('FR-024: other keys are left alone', () => {
        const handed = vi.fn();
        fixture.componentInstance.arrowDown.subscribe(handed);
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', keyCode: 38, bubbles: true }));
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

const suggestion = (phrase: string): Suggestion => ({
    phrase,
    segments: [
        { text: phrase.slice(0, 2), matched: true },
        { text: phrase.slice(2), matched: false },
    ],
    weight: 1,
});
const SUGGESTIONS: readonly Suggestion[] = [suggestion('moon landing'), suggestion('mars rover')];

describe('SearchBoxComponent with suggestions (query history)', () => {
    let fixture: ComponentFixture<SearchBoxComponent>;
    let field: HTMLInputElement;
    let announce: Mock<() => Promise<void>>;

    const options = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('mat-option'));
    const optionTexts = (): string[] => options().map(o => o.textContent?.replace(/\s+/g, ' ').trim() ?? '');

    /** The panel reacts to option changes after a macrotask (`delay(0)` inside the trigger). */
    async function settle(): Promise<void> {
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
        await fixture.whenStable();
    }

    function press(key: string, keyCode: number, init: KeyboardEventInit = {}): KeyboardEvent {
        const event = new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true, ...init });
        field.dispatchEvent(event);
        return event;
    }

    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    async function render(suggestions: readonly Suggestion[], value = ''): Promise<void> {
        announce = vi.fn<() => Promise<void>>(() => Promise.resolve());
        logger = { warn: vi.fn(), error: vi.fn() };
        await TestBed.configureTestingModule({
            imports: [SearchBoxComponent],
            providers: [
                { provide: LiveAnnouncer, useValue: { announce } },
                { provide: AppLogger, useValue: logger },
            ],
        }).compileComponents();
        fixture = TestBed.createComponent(SearchBoxComponent);
        fixture.componentRef.setInput('suggestions', suggestions);
        fixture.componentRef.setInput('value', value);
        await settle();
        const input = (fixture.nativeElement as HTMLElement).querySelector('input');
        if (!input) throw new Error('no input rendered');
        field = input;
    }

    it('FR-007, FR-011, FR-013: the panel opens on focus with one option per suggestion, matched parts marked', async () => {
        await render(SUGGESTIONS);
        expect(document.activeElement).toBe(field);
        expect(optionTexts()).toEqual(['moon landing', 'mars rover']);
        expect(options()[0]?.querySelector('mark')?.textContent).toBe('mo');
    });

    it('FR-007: suggestions that arrive while the field is focused open the panel without another keystroke', async () => {
        await render([]);
        expect(options()).toEqual([]);
        fixture.componentRef.setInput('suggestions', SUGGESTIONS);
        await settle();
        expect(optionTexts()).toEqual(['moon landing', 'mars rover']);
    });

    it('FR-018: the field is a combobox bound to a listbox, and the count is announced once per change', async () => {
        await render(SUGGESTIONS);
        expect(field.getAttribute('role')).toBe('combobox');
        expect(field.getAttribute('aria-expanded')).toBe('true');
        expect(document.querySelector('[role="listbox"]')).not.toBeNull();
        expect(announce).toHaveBeenCalledTimes(1);
        expect(announce).toHaveBeenLastCalledWith('2 suggestions');

        fixture.componentRef.setInput('suggestions', [suggestion('moon landing'), suggestion('mars rover')]);
        await settle();
        expect(announce).toHaveBeenCalledTimes(1);

        fixture.componentRef.setInput('suggestions', [suggestion('moon landing')]);
        await settle();
        expect(announce).toHaveBeenCalledTimes(2);
        expect(announce).toHaveBeenLastCalledWith('1 suggestion');
    });

    it('FR-018 (review): an announcement that fails is logged, not left as an unhandled rejection', async () => {
        await render(SUGGESTIONS);
        announce.mockImplementation(() => Promise.reject(new Error('no live region')));
        fixture.componentRef.setInput('suggestions', [suggestion('moon landing')]);
        await settle();
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/announce/i), expect.anything());
    });

    it('FR-014, FR-016: clicking a suggestion reports the phrase, shows it in the field and closes the panel', async () => {
        await render(SUGGESTIONS, 'mo');
        const picked = vi.fn();
        fixture.componentInstance.suggestionPicked.subscribe(picked);
        options()[1]?.click();
        await settle();
        expect(picked).toHaveBeenCalledWith('mars rover');
        expect(field.value).toBe('mars rover');
        expect(options()).toEqual([]);
    });

    it('FR-015: Arrow Down highlights the first suggestion instead of leaving the field; Enter picks it', async () => {
        await render(SUGGESTIONS);
        const handed = vi.fn();
        const picked = vi.fn();
        fixture.componentInstance.arrowDown.subscribe(handed);
        fixture.componentInstance.suggestionPicked.subscribe(picked);

        press('ArrowDown', 40);
        await fixture.whenStable();
        expect(handed).not.toHaveBeenCalled();
        expect(field.getAttribute('aria-activedescendant')).toBe(options()[0]?.id);

        press('Enter', 13);
        await settle();
        expect(picked).toHaveBeenCalledWith('moon landing');
    });

    it('FR-015, FR-016, FR-024: Escape closes the panel without touching the field; Arrow Down then reaches the results', async () => {
        await render(SUGGESTIONS, 'mo');
        const handed = vi.fn();
        const toggled: boolean[] = [];
        fixture.componentInstance.arrowDown.subscribe(handed);
        fixture.componentInstance.panelToggled.subscribe((open: boolean) => toggled.push(open));

        press('Escape', 27);
        await settle();
        expect(options()).toEqual([]);
        expect(field.value).toBe('mo');
        expect(toggled.at(-1)).toBe(false);

        const event = press('ArrowDown', 40);
        await settle();
        expect(handed).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBe(true);
        expect(options()).toEqual([]);
    });

    it('FR-018: opening and closing the panel is reported so the page can hide what the panel covers', async () => {
        await render([]);
        const toggled: boolean[] = [];
        fixture.componentInstance.panelToggled.subscribe((open: boolean) => toggled.push(open));
        fixture.componentRef.setInput('suggestions', SUGGESTIONS);
        await settle();
        expect(toggled).toEqual([true]);
        fixture.componentRef.setInput('suggestions', []);
        await settle();
        expect(toggled).toEqual([true, false]);
    });

    it('FR-019: Shift+Delete removes the highlighted suggestion without picking it or changing the field', async () => {
        await render(SUGGESTIONS, 'mo');
        const removed = vi.fn();
        const picked = vi.fn();
        fixture.componentInstance.suggestionRemoved.subscribe(removed);
        fixture.componentInstance.suggestionPicked.subscribe(picked);

        press('ArrowDown', 40);
        await fixture.whenStable();
        const event = press('Delete', 46, { shiftKey: true });
        expect(removed).toHaveBeenCalledWith('moon landing');
        expect(picked).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(true);
        expect(field.value).toBe('mo');
    });

    it('FR-019: Shift+Delete with nothing highlighted removes nothing', async () => {
        await render(SUGGESTIONS, 'mo');
        const removed = vi.fn();
        fixture.componentInstance.suggestionRemoved.subscribe(removed);
        press('Delete', 46, { shiftKey: true });
        expect(removed).not.toHaveBeenCalled();
    });

    it('FR-019: the remove control inside an option reports the phrase and does not pick the option', async () => {
        await render(SUGGESTIONS, 'mo');
        const removed = vi.fn();
        const picked = vi.fn();
        fixture.componentInstance.suggestionRemoved.subscribe(removed);
        fixture.componentInstance.suggestionPicked.subscribe(picked);
        options()[0]?.querySelector<HTMLElement>('[title^="Remove"]')?.click();
        await settle();
        expect(removed).toHaveBeenCalledWith('moon landing');
        expect(picked).not.toHaveBeenCalled();
        expect(field.value).toBe('mo');
    });
});
