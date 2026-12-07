import { NgOptimizedImage } from '@angular/common';
import { Component, computed, input, linkedSignal } from '@angular/core';

/**
 * One item of the images panel (annotated-images FR-007, FR-008, FR-019, FR-021): a fixed-height listbox
 * option with the library's thumbnail in a reserved box — offline, the copy saved on the device, else a
 * placeholder saying it needs a connection (as a result row does, PWA FR-011, FR-012); a placeholder too
 * when there is none or it fails — the
 * title cut to one line, the polygon count and, offline, the "Needs a connection" mark. Its accessible
 * name carries the full title. Presentational: the panel owns activation and the keyboard. Its inputs are
 * values, not the item object: a list rebuilt with an equal item changes no input, so nothing re-renders
 * (SC-003, review HIGH 1).
 */
@Component({
    selector: 'app-annotated-image-item',
    imports: [NgOptimizedImage],
    host: {
        role: 'option',
        class: 'grid h-[var(--annotated-item-height)] cursor-pointer grid-cols-[3.5rem_1fr] items-center gap-3 rounded-md px-2 hover:bg-surface-container',
        '[id]': 'optionId()',
        '[attr.aria-label]': 'label()',
        '[attr.aria-selected]': 'active()',
        '[class.bg-secondary-container]': 'active()',
    },
    templateUrl: './annotated-image-item.component.html',
    styleUrl: './annotated-image-item.component.scss',
})
export class AnnotatedImageItemComponent {
    readonly title = input.required<string>();
    readonly polygonCount = input.required<number>();
    /** FR-007: the library's thumbnail, `null` until looked up or when it has none. */
    readonly thumbnailUrl = input<string | null>(null);
    /** FR-019: offline, and its larger image is not saved on the device. */
    readonly needsConnection = input(false);
    /** FR-007, FR-019 (QA 2026-12-07 BUG 1): offline, the object URL of its thumbnail saved on the device. */
    readonly savedSrc = input<string | null>(null);
    /** The id `aria-activedescendant` points at. */
    readonly optionId = input.required<string>();
    readonly active = input(false);
    /** PWA FR-012: the device reports itself offline. */
    readonly offline = input(false);

    /** Reset whenever the virtual list recycles this item for another image (another thumbnail). */
    protected readonly failed = linkedSignal({ source: this.thumbnailUrl, computation: () => false });
    protected readonly thumbnail = computed(() => (this.failed() ? null : this.thumbnailUrl()));
    protected readonly count = computed(() => {
        const n = this.polygonCount();
        return n === 1 ? '1 polygon' : `${n} polygons`;
    });
    protected readonly label = computed(
        () => `${this.title()}, ${this.count()}${this.needsConnection() ? ', needs a connection' : ''}`,
    );
}
