import { Component, computed, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';

/** FR-029: what the editor can do, in one line that never covers the picture. */
export const DEFAULT_HINT =
    'Click to add points, click the first point to close. Drag to move, use the handle to rotate, Delete removes the selected one.';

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
