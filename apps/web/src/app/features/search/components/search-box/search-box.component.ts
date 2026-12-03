import { afterNextRender, Component, computed, ElementRef, input, model, output, viewChild } from '@angular/core';
import { MatFormField, MatHint, MatPrefix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

/**
 * The search field (FR-001): reports every keystroke, refuses phrases over
 * the maximum length and says so (FR-004), takes focus when the page shows,
 * and hands Arrow Down to the result list (FR-024). Query history later adds
 * its suggestion panel around the same input.
 */
@Component({
    selector: 'app-search-box',
    imports: [MatFormField, MatInput, MatPrefix, MatHint],
    templateUrl: './search-box.component.html',
    styleUrl: './search-box.component.scss',
})
export class SearchBoxComponent {
    readonly value = model('');
    readonly maxLength = input(100);
    readonly arrowDown = output<void>();

    /** FR-004: the field stops accepting input at the limit and says why. */
    protected readonly atLimit = computed(() => this.value().length >= this.maxLength());

    private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');

    constructor() {
        afterNextRender(() => this.focus());
    }

    /** The page calls this when Escape leaves the result list (FR-024). */
    focus(): void {
        this.field().nativeElement.focus();
    }

    protected onArrowDown(event: Event): void {
        event.preventDefault();
        this.arrowDown.emit();
    }
}
