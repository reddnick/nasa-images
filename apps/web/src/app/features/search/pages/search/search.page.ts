import {
    afterNextRender,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButton, MatIconButton } from '@angular/material/button';
import { Store } from '@ngrx/store';

import { HISTORY_CONFIG } from '../../../../core/config/history-config.token';
import { NASA_API_BASE_URL } from '../../../../core/config/nasa-api-base-url.token';
import { SEARCH_CONFIG } from '../../../../core/config/search-config.token';
import { NETWORK_ONLINE } from '../../../../core/lifecycle/online.token';
import { SEARCH_ROW_EXTRA } from '../../../../core/ui/search-row-extra.token';
import { AsyncStateComponent, LazyDialog, PreconnectOnFocusDirective } from '../../../../shared';
import { ResultListComponent } from '../../components/result-list/result-list.component';
import { SearchBoxComponent } from '../../components/search-box/search-box.component';
import { savedAgo } from '../../data/saved-ago';
import { suggest } from '../../data/suggest';
import { historyActions } from '../../state/history.actions';
import { selectHistoryCount, selectWordIndex } from '../../state/history.selectors';
import { searchActions } from '../../state/search.actions';
import { Tail } from '../../state/search.reducer';
import {
    selectCounts,
    selectError,
    selectPhrase,
    selectResults,
    selectSavedAt,
    selectSavedThumbnails,
    selectScrollIndex,
    selectStatus,
    selectTail,
} from '../../state/search.selectors';

import { RowExtraDirective } from './row-extra.directive';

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
    imports: [
        SearchBoxComponent,
        ResultListComponent,
        AsyncStateComponent,
        PreconnectOnFocusDirective,
        MatButton,
        MatIconButton,
        RowExtraDirective,
    ],
    templateUrl: './search.page.html',
    styleUrl: './search.page.scss',
})
export class SearchPage {
    private readonly store = inject(Store);
    private readonly config = inject(SEARCH_CONFIG);
    private readonly historyConfig = inject(HISTORY_CONFIG);
    private readonly list = viewChild(ResultListComponent);
    private readonly box = viewChild(SearchBoxComponent);

    /** Query history (FR-007): suggestions are derived here, synchronously, from the memoised word index. */
    private readonly wordIndex = this.store.selectSignal(selectWordIndex);
    protected readonly historyCount = this.store.selectSignal(selectHistoryCount);
    protected readonly suggestionsOpen = signal(false);

    protected readonly status = this.store.selectSignal(selectStatus);
    protected readonly phrase = this.store.selectSignal(selectPhrase);
    protected readonly results = this.store.selectSignal(selectResults);
    protected readonly counts = this.store.selectSignal(selectCounts);
    protected readonly error = this.store.selectSignal(selectError);
    private readonly tailOrNull = this.store.selectSignal(selectTail);
    protected readonly tail = computed((): Tail => this.tailOrNull() ?? IDLE_TAIL);
    /** PWA FR-011: saved thumbnails of the rows, shown offline. */
    protected readonly savedThumbnails = this.store.selectSignal(selectSavedThumbnails);
    /** PWA FR-012: the rows say a thumbnail needs a connection while the device reports itself offline. */
    protected readonly offline = computed(() => !this.online());
    private readonly online = toSignal(inject(NETWORK_ONLINE), { requireSync: true });

    /** FR-021: read once when the page is created; the list scrolls there and leaving saves the newest value. */
    protected readonly restoreIndex = this.store.selectSignal(selectScrollIndex)();
    private lastScrollIndex = this.restoreIndex;
    /** PWA FR-015: the use of the open panel was reported for this opening. */
    private isPanelUseReported = false;
    /** FR-020: set when this page raised a clear; the focus returns to the field once the history is empty. */
    private clearAsked = false;

    /** FR-021: the field shows the phrase the user left with. */
    protected readonly input = signal(this.phrase());
    protected readonly suggestions = computed(() => suggest(this.wordIndex(), this.input(), this.historyConfig));
    protected readonly maxLength = this.config.maxLength;
    protected readonly prefetchRows = this.config.prefetchRows;
    protected readonly rowHeight = ROW_HEIGHT_PX;
    /** ADR-0015: whether the routes put something after "Clear history" (annotated-images: "Images with polygons"). */
    protected readonly hasRowExtra = inject(SEARCH_ROW_EXTRA) !== null;
    /** SC-001: the field warms this connection on focus, so the first search skips the TLS handshake. */
    protected readonly nasaApiOrigin = new URL(inject(NASA_API_BASE_URL)).origin;

    protected readonly hintTitle = computed(() =>
        this.status() === 'too-short'
            ? `Type at least ${this.config.minLength} characters`
            : 'Search the NASA image library',
    );
    protected readonly loadingTitle = computed(() => `Searching for “${this.phrase()}”…`);
    protected readonly emptyTitle = computed(() => `No results for “${this.phrase()}”`);
    protected readonly errorMessage = computed(() => this.error()?.message ?? '');
    /** PWA FR-009: offline, a phrase without saved results. */
    protected readonly offlineTitle = computed(() => `“${this.phrase()}” needs a connection`);
    private readonly savedAt = this.store.selectSignal(selectSavedAt);
    /** PWA FR-009: a list shown from saved results says when it was fetched. */
    protected readonly savedLine = computed(() => {
        const savedAt = this.savedAt();
        return savedAt === null ? null : savedAgo(savedAt, Date.now());
    });

    constructor() {
        // Owner 2026-12-05 ("Yes, load in the background"): once the field is drawn — the page is usable —
        // the dialog code loads at the browser's next idle period, so the first dialog never waits.
        const dialogs = inject(LazyDialog);
        afterNextRender(() => dialogs.prefetchWhenIdle());
        // FR-020 (changed 2026-12-03): the "Clear history" button goes with the last phrase; the focus
        // must not fall to the page body, so it returns to the field — only after a clear this page
        // asked for. A history emptied by another tab (FR-025) leaves the focus where it is (review).
        effect(() => {
            if (this.historyCount() > 0 || !this.clearAsked) return;
            this.clearAsked = false;
            untracked(() => this.box()?.focus());
        });
        inject(DestroyRef).onDestroy(() => {
            // Sync FR-010: a page left with the suggestions open must not hold incoming phrases back.
            if (this.suggestionsOpen()) this.store.dispatch(historyActions.suggestionsToggled({ open: false }));
            if (this.status() === 'ready') {
                this.store.dispatch(searchActions.scrollIndexSaved({ index: this.lastScrollIndex }));
            }
        });
    }

    protected onInput(raw: string): void {
        this.input.set(raw);
        this.store.dispatch(searchActions.inputChanged({ raw, immediate: false }));
    }

    /** FR-014: a picked suggestion searches at once — the box leaves the field's value to the page. */
    protected onSuggestionPicked(phrase: string): void {
        this.input.set(phrase);
        this.store.dispatch(searchActions.inputChanged({ raw: phrase, immediate: true }));
    }

    /** The page hides its hint meanwhile; sync FR-010: phrases from elsewhere wait while it is open. */
    protected onPanelToggled(open: boolean): void {
        this.isPanelUseReported = false;
        this.suggestionsOpen.set(open);
        this.store.dispatch(historyActions.suggestionsToggled({ open }));
    }

    /** PWA FR-015 (changed 2026-12-06): only a panel the user has used holds a new version back — said once per opening. */
    protected onPanelUsed(): void {
        if (this.isPanelUseReported) return;
        this.isPanelUseReported = true;
        this.store.dispatch(historyActions.suggestionsUsed());
    }

    protected onSuggestionRemoved(phrase: string): void {
        this.store.dispatch(historyActions.removed({ phrase }));
    }

    /** FR-020: the confirmation is the confirmClear effect's business. */
    protected onClearHistory(): void {
        this.clearAsked = true;
        this.store.dispatch(historyActions.clearRequested());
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

    /** PWA FR-011: only a row really shown on screen has its thumbnail saved. */
    protected onThumbnailShown(url: string): void {
        this.store.dispatch(searchActions.thumbnailShown({ url }));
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
