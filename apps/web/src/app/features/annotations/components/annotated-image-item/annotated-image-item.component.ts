import { NgOptimizedImage } from '@angular/common';
import { Component, computed, input, linkedSignal } from '@angular/core';

import { AnnotatedImageItem } from '../../data/annotated-images.models';

/**
 * One item of the images panel (annotated-images FR-007, FR-008, FR-019, FR-021): a fixed-height listbox
 * option with the library's thumbnail in a reserved box — a placeholder when there is none, it fails, or
 * the device is offline (then saying it needs a connection, as a result row does, PWA FR-012) — the
 * title cut to one line, the polygon count and, offline, the "Needs a connection" mark. Its accessible
 * name carries the full title. Presentational: the panel owns activation and the keyboard.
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
    readonly item = input.required<AnnotatedImageItem>();
    /** The id `aria-activedescendant` points at. */
    readonly optionId = input.required<string>();
    readonly active = input(false);
    /** PWA FR-012: the device reports itself offline. */
    readonly offline = input(false);

    /** Reset whenever the virtual list recycles this item for another image. */
    protected readonly failed = linkedSignal({ source: this.item, computation: () => false });
    protected readonly thumbnail = computed(() => (this.failed() ? null : this.item().thumbnailUrl));
    protected readonly count = computed(() => {
        const n = this.item().polygonCount;
        return n === 1 ? '1 polygon' : `${n} polygons`;
    });
    protected readonly label = computed(() => {
        const { title, needsConnection } = this.item();
        return `${title}, ${this.count()}${needsConnection ? ', needs a connection' : ''}`;
    });
}
