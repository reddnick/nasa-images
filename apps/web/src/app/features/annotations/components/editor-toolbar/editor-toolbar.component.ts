import { Component, computed, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';

/** FR-029 (changed 2026-12-07): what the editor can do, in one line that never covers the picture. */
export const DEFAULT_HINT =
    'Click to add points. Enter, a double-click or the first point finishes the polygon; it is saved at once. ' +
    'Drag to move, the handle rotates, Delete removes the selected one.';
/** FR-029 (changed 2026-12-07): the line while a draft has fewer than three vertices. */
export const DRAFT_HINT_FEW = 'Add at least 3 points · Escape discards';
/** FR-029 (changed 2026-12-07): the line once the draft can close. */
export const DRAFT_HINT_CLOSABLE = 'Enter or the first point finishes this polygon · Escape discards it';

/**
 * The line under the picture (plan § Components): the hint or the editor's
 * last message, the count, the selected polygon's angle, and the two
 * removal controls. Presentational — inputs in, intents out.
 */
@Component({
    selector: 'app-editor-toolbar',
    imports: [MatButton],
    host: { class: 'flex flex-wrap items-center gap-x-4 gap-y-2' },
    templateUrl: './editor-toolbar.component.html',
})
export class EditorToolbarComponent {
    readonly count = input.required<number>();
    /** Degrees of the selected polygon, `null` without a selection (FR-021). */
    readonly angle = input<number | null>(null);
    readonly hint = input<string | null>(null);
    readonly hasSelection = input(false);

    readonly deleteSelected = output<void>();
    readonly removeAll = output<void>();

    protected readonly hintText = computed(() => this.hint() ?? DEFAULT_HINT);
    protected readonly countLabel = computed(() => (this.count() === 1 ? '1 polygon' : `${this.count()} polygons`));
    protected readonly angleLabel = computed(() => {
        const angle = this.angle();
        // `+ 0` turns a rounded -0 into 0, so the readout never shows "-0°".
        return angle === null ? '' : `${Math.round(angle) + 0}°`;
    });
    protected readonly isEmpty = computed(() => this.count() === 0);
    protected readonly isDeleteDisabled = computed(() => !this.hasSelection());
}
