import { Component, computed, input, output } from '@angular/core';

import { Suggestion } from '../../data/history.models';

/**
 * One suggested phrase (FR-013): the matched parts as `<mark>`, the rest as
 * text, and a "remove" hit area (FR-019). The hit area is deliberately not
 * a button: a focusable control inside an option is "nested interactive"
 * for assistive technology, which gets Shift+Delete on the highlighted
 * option instead. The click is caught on the host so it never reaches the
 * option around it.
 */
@Component({
    selector: 'app-suggestion',
    host: {
        class: 'flex w-full min-w-0 items-center gap-2',
        '(click)': 'onClick($event)',
        '(mousedown)': 'onMouseDown($event)',
    },
    templateUrl: './suggestion.component.html',
    styleUrl: './suggestion.component.scss',
})
export class SuggestionComponent {
    readonly suggestion = input.required<Suggestion>();
    readonly removed = output<void>();

    protected readonly removeTitle = computed(() => `Remove '${this.suggestion().phrase}' from history`);

    protected onClick(event: Event): void {
        if (!this.isOnRemove(event)) return;
        event.stopPropagation();
        event.preventDefault();
        this.removed.emit();
    }

    /**
     * QA BUG-2: pressing the hit area must not move the focus out of the
     * search field — the panel would stay open with nothing driving it and
     * the arrows would stop working (FR-015, FR-016).
     */
    protected onMouseDown(event: Event): void {
        if (this.isOnRemove(event)) event.preventDefault();
    }

    private isOnRemove(event: Event): boolean {
        return event.target instanceof Element && event.target.closest('[data-remove]') !== null;
    }
}
