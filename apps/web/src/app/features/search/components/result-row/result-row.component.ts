import { DatePipe, NgOptimizedImage } from '@angular/common';
import { Component, computed, input, linkedSignal } from '@angular/core';

import { SearchResult } from '../../data/search.models';

/**
 * One row of the result list (FR-022): a fixed-height listbox option
 * (FR-012, FR-024) with a lazy thumbnail that falls back to a placeholder
 * when the source has none or it fails to load (FR-016). Presentational:
 * the list owns activation and keyboard handling.
 */
@Component({
    selector: 'app-result-row',
    imports: [DatePipe, NgOptimizedImage],
    host: {
        role: 'option',
        class: 'grid h-[var(--row-height)] cursor-pointer grid-cols-[var(--thumb-size)_1fr] items-center gap-3 rounded-md px-2 hover:bg-surface-container',
        '[id]': 'rowId()',
        '[attr.aria-selected]': 'active()',
        '[class.bg-secondary-container]': 'active()',
    },
    templateUrl: './result-row.component.html',
    styleUrl: './result-row.component.scss',
})
export class ResultRowComponent {
    readonly result = input.required<SearchResult>();
    /** The id `aria-activedescendant` points at. */
    readonly rowId = input.required<string>();
    readonly active = input(false);

    /** Reset whenever the virtual list recycles this row for another result. */
    protected readonly failed = linkedSignal({ source: this.result, computation: () => false });
    protected readonly thumbnail = computed(() => (this.failed() ? null : this.result().thumbnailUrl));
}
