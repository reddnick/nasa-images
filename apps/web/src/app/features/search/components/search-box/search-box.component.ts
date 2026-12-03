import { afterNextRender, Component, ElementRef, input, model, output, viewChild } from '@angular/core';
import { IconField } from 'primeng/iconfield';
import { InputIcon } from 'primeng/inputicon';
import { InputText } from 'primeng/inputtext';

/**
 * The search field (FR-001): reports every keystroke, refuses phrases over
 * the maximum length (FR-004), takes focus when the page shows, and hands
 * Arrow Down to the result list (FR-024). Query history later adds its
 * suggestion panel around the same input.
 */
@Component({
    selector: 'app-search-box',
    imports: [IconField, InputIcon, InputText],
    templateUrl: './search-box.component.html',
    styleUrl: './search-box.component.scss',
})
export class SearchBoxComponent {
    readonly value = model('');
    readonly maxLength = input(100);
    readonly arrowDown = output<void>();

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
