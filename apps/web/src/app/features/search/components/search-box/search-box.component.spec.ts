import { LiveAnnouncer } from '@angular/cdk/a11y';
import { PLATFORM_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Mock } from 'vitest';

import { APP_READY_ATTRIBUTE } from '../../../../core/lifecycle/takeover';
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

    describe('PWA FR-015 (changed 2026-12-06): using the open list', () => {
        let used: number;

        async function renderOpen(): Promise<void> {
            await render(SUGGESTIONS);
            used = 0;
            fixture.componentInstance.panelUsed.subscribe(() => used++);
        }

        it('a list opened by the focus alone is not reported as used', async () => {
            await renderOpen();
            expect(optionTexts()).toEqual(['moon landing', 'mars rover']);
            expect(used).toBe(0);
        });

        it('typing while it is open uses it', async () => {
            await renderOpen();
            field.value = 'm';
            field.dispatchEvent(new Event('input'));
            expect(used).toBeGreaterThan(0);
        });

        it('moving the highlight with the arrow keys uses it', async () => {
            await renderOpen();
            press('ArrowDown', 40);
            await settle();
            expect(used).toBeGreaterThan(0);
        });

        it('the pointer over a suggestion uses it', async () => {
            await renderOpen();
            options()[0]?.dispatchEvent(new PointerEvent('pointerenter'));
            expect(used).toBeGreaterThan(0);
        });
    });
});

/**
 * platform/prerender: the app takes over a prebuilt field that the user may already have typed into or
 * moved focus away from. Hydration keeps that DOM node; here the renderer's new `<input>` stands in for
 * it, already holding the typed text — the component must adopt it, never overwrite it.
 */
describe('SearchBoxComponent at takeover (platform/prerender)', () => {
    let fixture: ComponentFixture<SearchBoxComponent>;
    let field: HTMLInputElement;
    let changes: string[];
    const cleanups: (() => void)[] = [];

    afterEach(() => {
        cleanups.splice(0).forEach(cleanup => cleanup());
        vi.restoreAllMocks();
    });

    /** Every `<input>` the renderer creates holds `typed`, with the caret or selection given. */
    function typedBeforeTakeover(typed: string, selection: readonly [number, number]): void {
        const create = document.createElement.bind(document);
        vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
            const element = create(tag, options);
            if (element instanceof HTMLInputElement) {
                element.value = typed;
                element.setSelectionRange(selection[0], selection[1]);
            }
            return element;
        });
    }

    /** Focus events never reach the field's listeners — as with a field focused before the app ran. */
    function focusEventsAlreadyHappened(): void {
        // Only the browser's own (trusted) focus events: the component may still announce a focus it found.
        const swallow = (event: Event): void => {
            if (event.isTrusted) event.stopImmediatePropagation();
        };
        document.addEventListener('focusin', swallow, true);
        document.addEventListener('focus', swallow, true);
        cleanups.push(() => {
            document.removeEventListener('focusin', swallow, true);
            document.removeEventListener('focus', swallow, true);
        });
    }

    async function render(suggestions: readonly Suggestion[] = []): Promise<void> {
        await TestBed.configureTestingModule({
            imports: [SearchBoxComponent],
            providers: [{ provide: LiveAnnouncer, useValue: { announce: () => Promise.resolve() } }],
        }).compileComponents();
        fixture = TestBed.createComponent(SearchBoxComponent);
        changes = [];
        fixture.componentInstance.value.subscribe((value: string) => changes.push(value));
        fixture.componentRef.setInput('suggestions', suggestions);
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
        await fixture.whenStable();
        const input = (fixture.nativeElement as HTMLElement).querySelector('input');
        if (!input) throw new Error('no input rendered');
        field = input;
    }

    it('FR-010: adopts text typed before takeover, with its selection — the field is never rewritten', async () => {
        typedBeforeTakeover('moon', [1, 3]);
        await render();
        expect(field.value).toBe('moon');
        expect([field.selectionStart, field.selectionEnd]).toEqual([1, 3]);
        expect(fixture.componentInstance.value()).toBe('moon');
        expect(changes).toEqual(['moon']);
    });

    it('FR-010: an empty field at takeover stays empty and reports nothing', async () => {
        await render();
        expect(field.value).toBe('');
        expect(changes).toEqual([]);
    });

    it('FR-011: leaves focus where the user moved it before takeover', async () => {
        const elsewhere = document.body.appendChild(document.createElement('button'));
        cleanups.push(() => elsewhere.remove());
        elsewhere.focus();
        await render();
        expect(document.activeElement).toBe(elsewhere);
    });

    it('FR-011: focuses the field when nothing has focus', async () => {
        await render();
        expect(document.activeElement).toBe(field);
    });

    it('query-history US2-7: a field focused and empty at takeover opens the suggestions without a focus event', async () => {
        focusEventsAlreadyHappened();
        await render(SUGGESTIONS);
        expect(document.activeElement).toBe(field);
        expect(field.getAttribute('aria-expanded')).toBe('true');
        expect(document.querySelectorAll('mat-option')).toHaveLength(2);
    });

    it('QA 2026-12-06 BUG 1: a field focused before takeover is marked focused by Material at once, with no focus event', async () => {
        focusEventsAlreadyHappened();
        await render();
        await fixture.whenStable();
        expect(document.activeElement).toBe(field);
        expect((fixture.nativeElement as HTMLElement).querySelector('mat-form-field')?.classList).toContain(
            'mat-focused',
        );
    });

    it('FR-011: a field drawn in the browser has no autofocus — the browser would focus it before its bindings exist', async () => {
        await render();
        expect(field.hasAttribute('autofocus')).toBe(false);
    });

    it('FR-011: the prebuilt field (drawn while the page is built) carries autofocus, so it has focus before any script runs', async () => {
        TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
        await render();
        expect(field.hasAttribute('autofocus')).toBe(true);
    });

    it('typeahead US1: on a later page (a navigation inside the app) the field takes focus as before, even from the header', async () => {
        document.documentElement.setAttribute(APP_READY_ATTRIBUTE, '');
        cleanups.push(() => document.documentElement.removeAttribute(APP_READY_ATTRIBUTE));
        const headerLink = document.body.appendChild(document.createElement('a'));
        headerLink.href = '/';
        cleanups.push(() => headerLink.remove());
        headerLink.focus();
        await render();
        expect(document.activeElement).toBe(field);
    });
});
