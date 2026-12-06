import { DatePipe, NgOptimizedImage } from '@angular/common';
import { Component, computed, input, linkedSignal, output } from '@angular/core';

import { SearchResult } from '../../data/search.models';

/**
 * One row of the result list (FR-022): a fixed-height listbox option
 * (FR-012, FR-024) with a lazy thumbnail that falls back to a placeholder
 * when the source has none or it fails to load (FR-016). Presentational:
 * the list owns activation and keyboard handling.
 *
 * PWA FR-011, FR-012: three thumbnail branches — a saved thumbnail from its
 * object URL (`<img [src]>`: `NgOptimizedImage` refuses `blob:` URLs,
 * NG02952); offline without one, the placeholder saying it needs a
 * connection; otherwise the network image, which reports `shown` once it
 * has loaded, so only rows really seen are saved.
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
    /** PWA FR-011: the object URL of this row's saved thumbnail, when there is one. */
    readonly savedSrc = input<string | null>(null);
    /** PWA FR-012: the device reports itself offline. */
    readonly offline = input(false);
    /** PWA FR-011: the network thumbnail was shown on screen — its URL. */
    readonly shown = output<string>();

    /** Reset whenever the virtual list recycles this row for another result. */
    protected readonly failed = linkedSignal({ source: this.result, computation: () => false });
    protected readonly thumbnail = computed(() => (this.failed() ? null : this.result().thumbnailUrl));
}
