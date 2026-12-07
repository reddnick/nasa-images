import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Action } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { createAppError } from '../../../../core/error/app-error';
import { SEARCH_ROW_EXTRA } from '../../../../core/ui/search-row-extra.token';
import { LazyDialog } from '../../../../shared';
import { ResultListComponent } from '../../components/result-list/result-list.component';
import { SearchBoxComponent } from '../../components/search-box/search-box.component';
import { SearchBatch, SearchResult } from '../../data/search.models';
import { historyActions } from '../../state/history.actions';
import {
    createHistoryReducer,
    HISTORY_FEATURE_KEY,
    HistoryState,
    initialHistoryState,
} from '../../state/history.reducer';
import { searchActions } from '../../state/search.actions';
import { createSearchReducer, initialSearchState, SEARCH_FEATURE_KEY, SearchState } from '../../state/search.reducer';

import { SearchPage } from './search.page';

const result = (id: string): SearchResult => ({
    id,
    title: `Title ${id}`,
    dateCreated: '2020-01-01T00:00:00Z',
    center: null,
    thumbnailUrl: null,
    image: null,
});

const batch = (phrase: string, page: number, total: number, ids: readonly string[]): SearchBatch => ({
    phrase,
    page,
    total,
    results: ids.map(result),
});

const reducer = createSearchReducer({ batchSize: 50, browseCap: 10_000 });
const reduce = (...actions: Action[]): SearchState =>
    actions.reduce((state, action) => reducer(state, action), initialSearchState);

const READY = reduce(
    searchActions.searchRequested({ phrase: 'moon' }),
    searchActions.batchLoaded({ batch: batch('moon', 1, 20_299, ['a', 'b', 'c']), fetchedAt: 0 }),
    searchActions.scrollIndexSaved({ index: 42 }),
);

const historyReducer = createHistoryReducer({ maxEntries: 100, prefixWindowMs: 10_000 });
const HISTORY: HistoryState = [
    historyActions.remembered({ phrase: 'moon landing', matchCount: 5, at: 1_000 }),
    historyActions.remembered({ phrase: 'mars rover', matchCount: 3, at: 2_000 }),
].reduce((state, action) => historyReducer(state, action), initialHistoryState);

@Component({
    selector: 'app-row-extra-stub',
    template: '<button type="button" aria-label="Images with polygons"></button>',
})
class RowExtraStubComponent {}

describe('SearchPage', () => {
    let fixture: ComponentFixture<SearchPage>;
    let store: MockStore;
    let dispatched: Action[];
    let toggles: Action[];
    let host: HTMLElement;

    const options = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('mat-option'));
    const optionTexts = (): string[] => options().map(o => o.textContent?.replace(/\s+/g, ' ').trim() ?? '');
    const clearButton = (): HTMLButtonElement | undefined =>
        Array.from(host.querySelectorAll('button')).find(b =>
            /clear history/i.test(b.getAttribute('aria-label') ?? ''),
        );

    /** The suggestion panel reacts to option changes after a macrotask (`delay(0)` inside the trigger). */
    async function settle(): Promise<void> {
        await fixture.whenStable();
        await new Promise(resolve => setTimeout(resolve, 0));
        await fixture.whenStable();
    }

    async function render(search: SearchState, history: HistoryState = initialHistoryState): Promise<void> {
        await TestBed.configureTestingModule({
            imports: [SearchPage],
            providers: [
                provideMockStore({ initialState: { [SEARCH_FEATURE_KEY]: search, [HISTORY_FEATURE_KEY]: history } }),
            ],
        }).compileComponents();
        store = TestBed.inject(MockStore);
        dispatched = [];
        toggles = [];
        store.scannedActions$.subscribe(action => {
            // The suggestion gate (sync FR-010) is checked on its own, so it does not crowd the other tests.
            if (historyActions.suggestionsToggled.type === action.type) toggles.push(action);
            else if (action.type.startsWith('[Search]') || action.type.startsWith('[History]')) dispatched.push(action);
        });
        fixture = TestBed.createComponent(SearchPage);
        await settle();
        host = fixture.nativeElement as HTMLElement;
    }

    async function setState(search: SearchState): Promise<void> {
        store.setState({ [SEARCH_FEATURE_KEY]: search, [HISTORY_FEATURE_KEY]: initialHistoryState });
        await fixture.whenStable();
    }

    it('perf (owner 2026-12-05): once the field is drawn, the dialog code is prefetched when the browser is idle', async () => {
        const prefetchWhenIdle = vi.fn();
        TestBed.overrideProvider(LazyDialog, { useValue: { prefetchWhenIdle } });
        await render(initialSearchState);
        expect(host.querySelector('input[type="search"]')).not.toBeNull();
        expect(prefetchWhenIdle).toHaveBeenCalledTimes(1);
    });

    it('FR-018: idle shows a hint and no list', async () => {
        await render(initialSearchState);
        expect(host.textContent).toContain('Search the NASA image library');
        // FR-018 (changed 2026-12-06): the owner dropped the sentence that explained searching by typing.
        expect(host.textContent).not.toMatch(/results appear as you type/i);
        expect(host.querySelector('[role="listbox"]')).toBeNull();
    });

    describe("annotated-images FR-001, FR-002 (ADR-0015): the row's extra slot", () => {
        const rowButtons = (): string[] =>
            Array.from(host.querySelectorAll('[data-search-row] button')).map(b => b.getAttribute('aria-label') ?? '');

        it('renders what the routes put in the slot, after "Clear history", on the field\'s row', async () => {
            TestBed.overrideProvider(SEARCH_ROW_EXTRA, { useValue: RowExtraStubComponent });
            await render(initialSearchState, HISTORY);
            const row = host.querySelector('[data-search-row]');
            expect(row?.querySelector('input[type="search"]')).not.toBeNull();
            expect(rowButtons()).toEqual(['Clear history', 'Images with polygons']);
        });

        it('keeps its place when "Clear history" is not shown', async () => {
            TestBed.overrideProvider(SEARCH_ROW_EXTRA, { useValue: RowExtraStubComponent });
            await render(initialSearchState);
            expect(rowButtons()).toEqual(['Images with polygons']);
            // The history slot still holds its space, so the extra never moves (FR-002).
            expect(host.querySelector('[data-clear-history-slot]')).not.toBeNull();
        });

        it('renders nothing extra when the routes put nothing there', async () => {
            await render(initialSearchState, HISTORY);
            expect(rowButtons()).toEqual(['Clear history']);
            expect(host.querySelector('[data-search-row-extra]')).toBeNull();
        });
    });

    it('FR-004: a too-short phrase shows the minimum length', async () => {
        await render(reduce(searchActions.inputTooShort({ phrase: 'm' })));
        expect(host.textContent).toMatch(/at least 2 characters/i);
    });

    it('FR-018: loading is a status region naming the phrase', async () => {
        await render(reduce(searchActions.searchRequested({ phrase: 'moon' })));
        expect(host.querySelector('[role="status"]')?.textContent).toContain('moon');
    });

    it('FR-018, FR-019: the error state is an alert whose Try again dispatches a retry', async () => {
        const error = createAppError('network.unavailable', { status: 503 });
        await render(
            reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.batchFailed({ phrase: 'moon', page: 1, error }),
            ),
        );
        expect(host.querySelector('[role="alert"]')?.textContent).toContain(error.message);
        host.querySelector('button')?.click();
        expect(dispatched).toContainEqual(searchActions.retry());
    });

    it('FR-020: the empty state names the phrase', async () => {
        await render(
            reduce(
                searchActions.searchRequested({ phrase: 'xqzv' }),
                searchActions.batchLoaded({ batch: batch('xqzv', 1, 0, []), fetchedAt: 0 }),
            ),
        );
        expect(host.textContent).toContain('xqzv');
        expect(host.textContent).toMatch(/no results/i);
    });

    it('FR-008: ready shows the listbox with rows and the counts', async () => {
        await render(READY);
        expect(host.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
        expect(host.textContent?.replace(/\s+/g, ' ')).toContain('3 of 20,299');
    });

    it('SC-001: focusing the field warms the connection to the NASA API', async () => {
        await render(initialSearchState);
        const field = host.querySelector('input');
        if (!field) throw new Error('no field');
        field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        const hint = document.head.querySelector(
            'link[rel="preconnect"][href="https://images-api.nasa.gov"][crossorigin]',
        );
        expect(hint).not.toBeNull();
        fixture.destroy();
        expect(document.head.contains(hint)).toBe(false);
    });

    it('FR-001: typing dispatches the raw text, not immediate', async () => {
        await render(initialSearchState);
        const field = host.querySelector('input');
        if (!field) throw new Error('no field');
        field.value = 'mo';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        expect(dispatched).toContainEqual(searchActions.inputChanged({ raw: 'mo', immediate: false }));
    });

    it('FR-021: coming back shows the last phrase in the field and saves the newest scroll position on leaving', async () => {
        await render(READY);
        expect(host.querySelector('input')?.value).toBe('moon');
        const list = fixture.debugElement.query(By.directive(ResultListComponent))
            .componentInstance as ResultListComponent;
        list.scrollIndex.emit(7);
        fixture.destroy();
        expect(dispatched).toContainEqual(searchActions.scrollIndexSaved({ index: 7 }));
    });

    it('FR-021: leaving a page that has no list saves nothing', async () => {
        await render(initialSearchState);
        fixture.destroy();
        expect(dispatched).toEqual([]);
    });

    it("FR-023, FR-009, FR-019: the list's events become store actions", async () => {
        await render(READY);
        host.querySelector<HTMLElement>('#result-b')?.click();
        expect(dispatched).toContainEqual(searchActions.resultActivated({ id: 'b' }));

        const failedTail = reducer(
            reducer(READY, searchActions.loadMore()),
            searchActions.batchFailed({
                phrase: 'moon',
                page: 2,
                error: createAppError('network.offline', { status: 0 }),
            }),
        );
        await setState(failedTail);
        host.querySelector<HTMLButtonElement>('[role="alert"] button')?.click();
        expect(dispatched).toContainEqual(searchActions.retryTail());
    });

    it('FR-024: Arrow Down in the field moves focus to the listbox', async () => {
        await render(READY);
        const field = host.querySelector('input');
        field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
        await fixture.whenStable();
        const box = host.querySelector('[role="listbox"]');
        expect(document.activeElement).toBe(box);
        expect(box?.getAttribute('aria-activedescendant')).toBe('result-a');
    });

    it('FR-025: the page has no horizontal overflow classes and the list fills the remaining height', async () => {
        await render(READY);
        expect(host.querySelector('app-result-list')?.className).toContain('flex-1');
    });

    describe('query history', () => {
        it('FR-011 (history): a focused empty field suggests the recent phrases, most recent first', async () => {
            await render(initialSearchState, HISTORY);
            expect(optionTexts()).toEqual(['mars rover', 'moon landing']);
        });

        it('FR-007, FR-008 (history): the suggestions follow the typed words', async () => {
            await render(initialSearchState, HISTORY);
            const field = host.querySelector('input');
            if (!field) throw new Error('no field');
            field.value = 'la mo';
            field.dispatchEvent(new Event('input', { bubbles: true }));
            await settle();
            expect(optionTexts()).toEqual(['moon landing']);
        });

        it('FR-017 (history): typing while the panel is open still dispatches the ordinary, paused search', async () => {
            await render(initialSearchState, HISTORY);
            expect(options().length).toBeGreaterThan(0);
            const field = host.querySelector('input');
            if (!field) throw new Error('no field');
            field.value = 'mo';
            field.dispatchEvent(new Event('input', { bubbles: true }));
            await settle();
            expect(dispatched).toEqual([
                searchActions.inputChanged({ raw: 'mo', immediate: false }),
                historyActions.suggestionsUsed(),
            ]);
            expect(optionTexts()).toEqual(['moon landing']);
        });

        it('FR-014 (history): picking a suggestion fills the field and searches at once, without the pause', async () => {
            await render(initialSearchState, HISTORY);
            options()[1]?.click();
            await settle();
            expect(host.querySelector('input')?.value).toBe('moon landing');
            expect(dispatched).toContainEqual(searchActions.inputChanged({ raw: 'moon landing', immediate: true }));
            expect(dispatched).not.toContainEqual(
                searchActions.inputChanged({ raw: 'moon landing', immediate: false }),
            );
        });

        it('FR-019 (history): removing a suggestion forgets the phrase and starts no search', async () => {
            await render(initialSearchState, HISTORY);
            options()[0]?.querySelector<HTMLElement>('[title^="Remove"]')?.click();
            await settle();
            expect(dispatched).toEqual([historyActions.removed({ phrase: 'mars rover' })]);
        });

        it('FR-020 (history): Clear history is not offered while there is nothing to clear', async () => {
            await render(initialSearchState);
            expect(clearButton()).toBeUndefined();
        });

        it('FR-020 (history): Clear history asks before clearing — the page only raises the request', async () => {
            await render(initialSearchState, HISTORY);
            clearButton()?.click();
            expect(dispatched).toEqual([historyActions.clearRequested()]);
        });

        it('FR-020 (changed 2026-12-03): once the history this page asked to clear is empty, the focus returns to the search field', async () => {
            await render(initialSearchState, HISTORY);
            clearButton()?.focus();
            clearButton()?.click();
            expect(document.activeElement).toBe(clearButton());
            store.setState({ [SEARCH_FEATURE_KEY]: initialSearchState, [HISTORY_FEATURE_KEY]: initialHistoryState });
            await settle();
            expect(clearButton()).toBeUndefined();
            expect(document.activeElement).toBe(host.querySelector('input'));
        });

        it('FR-020, FR-025 (review): a history emptied elsewhere — another tab, the last phrase removed — does not move the focus', async () => {
            await render(initialSearchState, HISTORY);
            const elsewhere = document.createElement('button');
            document.body.append(elsewhere);
            elsewhere.focus();
            store.setState({ [SEARCH_FEATURE_KEY]: initialSearchState, [HISTORY_FEATURE_KEY]: initialHistoryState });
            await settle();
            expect(document.activeElement).toBe(elsewhere);
            elsewhere.remove();
        });

        it('FR-018 (history): the minimum-length hint stays out of the way while the panel is open', async () => {
            await render(reduce(searchActions.inputTooShort({ phrase: 'm' })), HISTORY);
            expect(options().length).toBeGreaterThan(0);
            expect(host.textContent).not.toMatch(/at least 2 characters/i);

            host.querySelector('input')?.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }),
            );
            await settle();
            expect(options()).toEqual([]);
            expect(host.textContent).toMatch(/at least 2 characters/i);
        });
    });

    describe('platform/prerender: the page the app takes over', () => {
        afterEach(() => vi.restoreAllMocks());

        it('FR-010: a phrase typed before takeover is searched once — one paused search, even if the typing is replayed', async () => {
            const create = document.createElement.bind(document);
            vi.spyOn(document, 'createElement').mockImplementation((tag: string, init?: ElementCreationOptions) => {
                const element = create(tag, init);
                if (element instanceof HTMLInputElement) element.value = 'moon';
                return element;
            });
            await render(initialSearchState);
            const field = host.querySelector('input');
            if (!field) throw new Error('no field');
            // Hydration's event replay hands the same keystroke to the app once it runs.
            field.dispatchEvent(new Event('input', { bubbles: true }));
            await settle();
            expect(field.value).toBe('moon');
            expect(dispatched.filter(action => action.type === searchActions.inputChanged.type)).toEqual([
                searchActions.inputChanged({ raw: 'moon', immediate: false }),
            ]);
        });

        it('FR-017: the list area holds the scripts message, outside the page states', async () => {
            await render(initialSearchState);
            const message = host.querySelector('section > noscript');
            expect(message?.textContent?.trim()).toBe('Searching needs scripts to be enabled in your browser.');
            await setState(READY);
            expect(host.querySelector('section > noscript')).toBe(message);
        });

        it('FR-013: the list area holds the load-failure message, hidden, with Reload, outside the page states', async () => {
            await render(initialSearchState);
            const failure = host.querySelector<HTMLElement>('section > [data-app-load-failed]');
            expect(failure?.hidden).toBe(true);
            expect(failure?.getAttribute('role')).toBe('alert');
            expect(failure?.textContent).toContain('The app could not load');
            const reload = failure?.querySelector('button');
            expect(reload?.textContent?.trim()).toBe('Reload');
            expect(reload?.type).toBe('button');
            expect(reload?.hasAttribute('data-app-reload')).toBe(true);
            await setState(READY);
            expect(host.querySelector('section > [data-app-load-failed]')).toBe(failure);
        });

        it('FR-008 (Q5): the clear-history slot is there with and without a history, so the field never changes size', async () => {
            await render(initialSearchState);
            const empty = host.querySelector<HTMLElement>('[data-clear-history-slot]');
            expect(empty).not.toBeNull();
            expect(empty?.children).toHaveLength(0);
            const emptyClasses = empty?.className;

            store.setState({ [SEARCH_FEATURE_KEY]: initialSearchState, [HISTORY_FEATURE_KEY]: HISTORY });
            await settle();
            const filled = host.querySelector<HTMLElement>('[data-clear-history-slot]');
            expect(filled?.className).toBe(emptyClasses);
            expect(filled?.contains(clearButton() ?? null)).toBe(true);
            // Icon only at every width: the label is the button's accessible name, never visible text.
            expect(clearButton()?.textContent?.trim()).toBe('');
        });
    });

    describe('sync FR-010: the suggestion gate', () => {
        it('opening and closing the suggestions is told to the store', async () => {
            await render(reduce(searchActions.inputTooShort({ phrase: 'm' })), HISTORY);
            expect(toggles).toEqual([historyActions.suggestionsToggled({ open: true })]);
            toggles = [];
            host.querySelector('input')?.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }),
            );
            await settle();
            expect(toggles).toEqual([historyActions.suggestionsToggled({ open: false })]);
        });

        it('leaving the page with the suggestions open releases the gate', async () => {
            await render(reduce(searchActions.inputTooShort({ phrase: 'm' })), HISTORY);
            toggles = [];
            fixture.destroy();
            expect(toggles).toEqual([historyActions.suggestionsToggled({ open: false })]);
        });

        it('leaving the page with the suggestions closed dispatches nothing', async () => {
            await render(READY);
            toggles = [];
            fixture.destroy();
            expect(toggles).toEqual([]);
        });
    });

    it('PWA FR-011: a row whose thumbnail was shown is reported to the store with its URL', async () => {
        await render(READY);
        const list = fixture.debugElement.query(By.directive(ResultListComponent))
            .componentInstance as ResultListComponent;
        list.thumbnailShown.emit('https://t/a');
        expect(dispatched).toContainEqual(searchActions.thumbnailShown({ url: 'https://t/a' }));
    });

    it('PWA FR-011: saved thumbnails reach the list', async () => {
        await render(
            reducer(
                READY,
                searchActions.savedThumbnailsResolved({ phrase: 'moon', sources: { 'https://t/a': 'blob:a' } }),
            ),
        );
        const list = fixture.debugElement.query(By.directive(ResultListComponent))
            .componentInstance as ResultListComponent;
        expect(list.savedThumbnails()).toEqual({ 'https://t/a': 'blob:a' });
        expect(list.offline()).toBe(false);
    });

    it('PWA FR-009: offline, a phrase without saved results shows an offline state naming it — not the error state', async () => {
        await render(
            reduce(
                searchActions.searchRequested({ phrase: 'jupiter' }),
                searchActions.savedBatchMissing({ phrase: 'jupiter' }),
            ),
        );
        expect(host.textContent).toContain('“jupiter” needs a connection');
        expect(host.textContent).toContain('It has not been saved for offline use.');
        expect(host.textContent).not.toMatch(/search failed/i);
        expect(host.querySelector('[role="listbox"]')).toBeNull();
    });

    it('PWA FR-009: saved results show when they were saved, above the rows', async () => {
        vi.setSystemTime(Date.UTC(2026, 11, 6, 12, 0, 0));
        await render(
            reduce(
                searchActions.searchRequested({ phrase: 'moon' }),
                searchActions.savedBatchLoaded({
                    batch: batch('moon', 1, 120, ['a', 'b']),
                    savedAt: Date.UTC(2026, 11, 6, 10, 0, 0),
                }),
            ),
        );
        expect(host.textContent).toContain('Saved 2 hours ago');
        expect(host.querySelector('[role="listbox"]')).not.toBeNull();
        vi.useRealTimers();
    });

    it('PWA FR-010: a list from the network says nothing about saving', async () => {
        await render(READY);
        expect(host.textContent).not.toMatch(/saved/i);
    });

    it('PWA FR-015 (changed 2026-12-06): using the open suggestion panel is reported to the store', async () => {
        await render(initialSearchState);
        const box = fixture.debugElement.query(By.directive(SearchBoxComponent))
            .componentInstance as SearchBoxComponent;
        box.panelUsed.emit();
        expect(dispatched).toContainEqual(historyActions.suggestionsUsed());
    });
});
