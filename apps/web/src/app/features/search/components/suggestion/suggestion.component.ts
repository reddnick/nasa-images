import { Component, computed, input, output } from '@angular/core';
import { MatIconButton } from '@angular/material/button';

import { Suggestion } from '../../data/history.models';

/**
 * One suggested phrase (FR-013): the matched parts as `<mark>`, the rest as
 * text, and a remove control (FR-019) that never steals the click from the
 * option around it and stays out of the Tab order — the option is the
 * focusable unit; Shift+Delete is the keyboard path.
 */
@Component({
    selector: 'app-suggestion',
    imports: [MatIconButton],
    host: { class: 'flex w-full items-center gap-2' },
    templateUrl: './suggestion.component.html',
    styleUrl: './suggestion.component.scss',
})
export class SuggestionComponent {
    readonly suggestion = input.required<Suggestion>();
    readonly removed = output<void>();

    protected readonly removeLabel = computed(() => `Remove '${this.suggestion().phrase}' from history`);

    protected onRemove(event: Event): void {
        event.stopPropagation();
        event.preventDefault();
        this.removed.emit();
    }
}
