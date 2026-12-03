import { Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { Store } from '@ngrx/store';

import { SEARCH_CONFIG } from '../../../../core/config/search-config.token';
import { AsyncStateComponent } from '../../../../shared';
import { ResultListComponent } from '../../components/result-list/result-list.component';
import { SearchBoxComponent } from '../../components/search-box/search-box.component';
import { searchActions } from '../../state/search.actions';
import { Tail } from '../../state/search.reducer';
import {
    selectCounts,
    selectError,
    selectPhrase,
    selectResults,
    selectScrollIndex,
    selectStatus,
    selectTail,
} from '../../state/search.selectors';

/** Row height in CSS px — must equal `--row-height` in styles.css (FR-012). */
export const ROW_HEIGHT_PX = 88;

const IDLE_TAIL: Tail = { kind: 'idle' };

/**
 * The routed container of the search feature (ADR-0002): reads selectors
 * as signals, dispatches the user's events, renders one of the page states
 * (FR-018). No business rules live here.
 */
@Component({
    selector: 'app-search-page',
    imports: [SearchBoxComponent, ResultListComponent, AsyncStateComponent],
    templateUrl: './search.page.html',
    styleUrl: './search.page.scss',
})
export class SearchPage {
    private readonly store = inject(Store);
    private readonly config = inject(SEARCH_CONFIG);
    private readonly list = viewChild(ResultListComponent);
    private readonly box = viewChild(SearchBoxComponent);

    protected readonly status = this.store.selectSignal(selectStatus);
    protected readonly phrase = this.store.selectSignal(selectPhrase);
    protected readonly results = this.store.selectSignal(selectResults);
    protected readonly counts = this.store.selectSignal(selectCounts);
    protected readonly error = this.store.selectSignal(selectError);
    private readonly tailOrNull = this.store.selectSignal(selectTail);
    protected readonly tail = computed((): Tail => this.tailOrNull() ?? IDLE_TAIL);

    /** FR-021: read once when the page is created; the list scrolls there and leaving saves the newest value. */
    protected readonly restoreIndex = this.store.selectSignal(selectScrollIndex)();
    private lastScrollIndex = this.restoreIndex;

    /** FR-021: the field shows the phrase the user left with. */
    protected readonly input = signal(this.phrase());
    protected readonly maxLength = this.config.maxLength;
    protected readonly prefetchRows = this.config.prefetchRows;
    protected readonly rowHeight = ROW_HEIGHT_PX;

    protected readonly hintTitle = computed(() =>
        this.status() === 'too-short'
            ? `Type at least ${this.config.minLength} characters`
            : 'Search the NASA image library',
    );
    protected readonly hintMessage = computed(() =>
        this.status() === 'too-short' ? '' : 'Results appear as you type — no button, no Enter.',
    );
    protected readonly loadingTitle = computed(() => `Searching for “${this.phrase()}”…`);
    protected readonly emptyTitle = computed(() => `No results for “${this.phrase()}”`);
    protected readonly errorMessage = computed(() => this.error()?.message ?? '');

    constructor() {
        inject(DestroyRef).onDestroy(() => {
            if (this.status() === 'ready') {
                this.store.dispatch(searchActions.scrollIndexSaved({ index: this.lastScrollIndex }));
            }
        });
    }

    protected onInput(raw: string): void {
        this.input.set(raw);
        this.store.dispatch(searchActions.inputChanged({ raw, immediate: false }));
    }

    protected onLoadMore(): void {
        this.store.dispatch(searchActions.loadMore());
    }

    protected onRetry(): void {
        this.store.dispatch(searchActions.retry());
    }

    protected onRetryTail(): void {
        this.store.dispatch(searchActions.retryTail());
    }

    protected onActivate(id: string): void {
        this.store.dispatch(searchActions.resultActivated({ id }));
    }

    protected onScrollIndex(index: number): void {
        this.lastScrollIndex = index;
    }

    protected focusList(): void {
        this.list()?.enterFromField();
    }

    protected focusBox(): void {
        this.box()?.focus();
    }
}
