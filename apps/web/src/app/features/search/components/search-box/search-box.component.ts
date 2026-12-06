import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT, isPlatformServer } from '@angular/common';
import {
    afterNextRender,
    afterRenderEffect,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    input,
    model,
    output,
    PLATFORM_ID,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {
    MatAutocomplete,
    MatAutocompleteSelectedEvent,
    MatAutocompleteTrigger,
    MatOption,
} from '@angular/material/autocomplete';
import { MatFormField, MatHint, MatPrefix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

import { isFirstPage } from '../../../../core/lifecycle/takeover';
import { AppLogger } from '../../../../core/logging/app-logger';
import { Suggestion } from '../../data/history.models';
import { SuggestionComponent } from '../suggestion/suggestion.component';

/**
 * The search field (FR-001): reports every keystroke, refuses phrases over
 * the maximum length and says so (FR-004), takes focus when the page shows,
 * and hands Arrow Down to the result list (FR-024).
 *
 * Query history wraps the same input in an autocomplete panel: one option
 * per suggestion, opened on focus and whenever suggestions exist, closed by
 * a pick, Escape, Tab or a click elsewhere (FR-007, FR-014–FR-016). The
 * panel owns Arrow Up/Down and Enter while it shows something; Arrow Down
 * reaches the results only when it does not.
 */
@Component({
    selector: 'app-search-box',
    imports: [
        MatFormField,
        MatInput,
        MatPrefix,
        MatHint,
        MatAutocomplete,
        MatAutocompleteTrigger,
        MatOption,
        SuggestionComponent,
    ],
    host: { '(keydown.arrowDown)': 'onArrowDown($event)' },
    templateUrl: './search-box.component.html',
    styleUrl: './search-box.component.scss',
})
export class SearchBoxComponent {
    readonly value = model('');
    readonly maxLength = input(100);
    readonly suggestions = input<readonly Suggestion[]>([]);
    readonly arrowDown = output<void>();
    /** A suggestion was chosen (FR-014); the page puts it in the field and searches at once. */
    readonly suggestionPicked = output<string>();
    /** The user asked to forget one suggestion (FR-019). */
    readonly suggestionRemoved = output<string>();
    /** The panel became visible (true) or went away (false) — the page hides its hint meanwhile. */
    readonly panelToggled = output<boolean>();
    /**
     * PWA FR-015 (changed 2026-12-06): the user interacted with the open panel — typed, moved the highlight
     * with the arrow keys or pointed at a suggestion.
     */
    readonly panelUsed = output<void>();

    /** FR-004: the field stops accepting input at the limit and says why. */
    protected readonly atLimit = computed(() => this.value().length >= this.maxLength());
    protected readonly focused = signal(false);
    /** FR-011: `autofocus` in the prebuilt page only (`''`), never on a field the browser draws (`null`). */
    protected readonly autofocus = isPlatformServer(inject(PLATFORM_ID)) ? '' : null;

    private readonly document = inject(DOCUMENT);
    private readonly announcer = inject(LiveAnnouncer);
    private readonly logger = inject(AppLogger);
    private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
    private readonly trigger = viewChild.required(MatAutocompleteTrigger);
    private announcedCount = 0;
    /** Until the first render, the native field is the user's (platform/prerender FR-010). */
    private isTakenOver = false;
    /** Read when created: the takeover mark is set once the first page is drawn, so later pages see it. */
    private readonly isOnFirstPage = isFirstPage(this.document);

    constructor() {
        afterNextRender(() => this.takeOver());
        // The model reaches the native field only when they differ, and never before the first render:
        // a `[value]` binding would write the model's '' over what was typed before takeover (FR-010).
        afterRenderEffect({
            write: () => {
                const value = this.value();
                const field = this.field().nativeElement;
                if (this.isTakenOver && field.value !== value) field.value = value;
            },
        });
        // FR-018: the count is announced when it changes while the field is in use — not per keystroke.
        effect(() => {
            const count = this.suggestions().length;
            if (!this.focused() || count === this.announcedCount) return;
            this.announcedCount = count;
            untracked(() => {
                this.announcer
                    .announce(count === 1 ? '1 suggestion' : `${count} suggestions`)
                    .catch((error: unknown) => this.logger.warn('Announcement failed', { count, error }));
            });
        });
    }

    /**
     * The first render — on a prebuilt page, the moment the app takes over the field (platform/prerender).
     * Text typed before then is adopted as if typed now (FR-010), and the caret stays where it is because
     * the field is not rewritten; a phrase the store kept (FR-021) fills an empty field. On the app's first
     * page focus moves only when nothing has it (FR-011); on a later one the field takes it as before. A field that already had focus never sends a focus event, so the
     * component marks it focused and, when it is empty, opens the suggestions (query history US2-7).
     */
    private takeOver(): void {
        const field = this.field().nativeElement;
        if (field.value !== '') this.value.set(field.value);
        else if (this.value() !== '') field.value = this.value();
        this.isTakenOver = true;
        const active = this.document.activeElement;
        // A later page (a navigation inside the app) focuses the field as before prerender.
        if (!this.isOnFirstPage || active === null || active === this.document.body) this.focus();
        if (this.document.activeElement !== field) return;
        // QA 2026-12-06 BUG 1: a focus the field already had sends no event, so Material's input would show
        // the focused look only after some later change. It learns of the focus now, from the same `focus`
        // event its own listener waits for — dispatched on the field alone, it moves nothing.
        if (!this.focused()) field.dispatchEvent(new FocusEvent('focus'));
        this.focused.set(true);
        if (field.value === '') this.trigger().openPanel();
    }

    /** PWA FR-015: an interaction counts only while the panel is open. */
    protected onPanelUsed(): void {
        if (this.trigger().panelOpen) this.panelUsed.emit();
    }

    /** The page calls this when Escape leaves the result list (FR-024). */
    focus(): void {
        this.field().nativeElement.focus();
    }

    /**
     * Runs after the autocomplete's own keydown handler (it listens on the
     * input, this listens on the host). When the panel was showing
     * suggestions it moved its highlight and prevented the default (FR-015);
     * otherwise it only re-attached an empty or dismissed panel, which is
     * closed again here so the results take the focus (FR-024).
     */
    protected onArrowDown(event: Event): void {
        if (event.defaultPrevented) return;
        this.trigger().closePanel();
        event.preventDefault();
        this.arrowDown.emit();
    }

    /**
     * Deliberately does not `value.set(phrase)`: the page owns the model and
     * sets it on `suggestionPicked` in the same tick; a set here would emit a
     * second `inputChanged` (not immediate) for the same phrase (review,
     * 2026-12-03). Material has already written the native input.
     */
    protected onPicked(event: MatAutocompleteSelectedEvent): void {
        const phrase: unknown = event.option.value;
        if (typeof phrase === 'string') this.suggestionPicked.emit(phrase);
    }

    /** Shift+Delete forgets the highlighted suggestion (FR-019) — the pointer path is the option's own button. */
    protected onRemoveActive(event: Event): void {
        const phrase: unknown = this.trigger().activeOption?.value;
        if (typeof phrase !== 'string') return;
        event.preventDefault();
        this.suggestionRemoved.emit(phrase);
    }
}
