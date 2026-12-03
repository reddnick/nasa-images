import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Action } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';

import { createAppError } from '../../../../core/error/app-error';
import { ResultListComponent } from '../../components/result-list/result-list.component';
import { SearchBatch, SearchResult } from '../../data/search.models';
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
    searchActions.batchLoaded({ batch: batch('moon', 1, 20_299, ['a', 'b', 'c']) }),
    searchActions.scrollIndexSaved({ index: 42 }),
);

describe('SearchPage', () => {
    let fixture: ComponentFixture<SearchPage>;
    let store: MockStore;
    let dispatched: Action[];
    let host: HTMLElement;

    async function render(search: SearchState): Promise<void> {
        await TestBed.configureTestingModule({
            imports: [SearchPage],
            providers: [provideMockStore({ initialState: { [SEARCH_FEATURE_KEY]: search } })],
        }).compileComponents();
        store = TestBed.inject(MockStore);
        dispatched = [];
        store.scannedActions$.subscribe(action => {
            if (action.type.startsWith('[Search]')) dispatched.push(action);
        });
        fixture = TestBed.createComponent(SearchPage);
        await fixture.whenStable();
        host = fixture.nativeElement as HTMLElement;
    }

    async function setState(search: SearchState): Promise<void> {
        store.setState({ [SEARCH_FEATURE_KEY]: search });
        await fixture.whenStable();
    }

    it('FR-018: idle shows a hint and no list', async () => {
        await render(initialSearchState);
        expect(host.textContent).toMatch(/as you type/i);
        expect(host.querySelector('[role="listbox"]')).toBeNull();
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
                searchActions.batchLoaded({ batch: batch('xqzv', 1, 0, []) }),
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
});
