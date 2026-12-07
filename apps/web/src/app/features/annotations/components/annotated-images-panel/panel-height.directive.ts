import { computed, Directive, input } from '@angular/core';

/**
 * Annotated-images FR-010: the virtual list's height — its items, up to a cap that keeps the panel within
 * the window — set on its host, since the viewport needs a size and templates bind no styles.
 */
@Directive({
    selector: '[appPanelHeight]',
    host: { '[style.height]': 'height()' },
})
export class PanelHeightDirective {
    /** How many items the list holds. */
    readonly appPanelHeight = input.required<number>();
    readonly itemHeight = input.required<number>();

    protected readonly height = computed(() => `min(${this.appPanelHeight() * this.itemHeight()}px, 60dvh)`);
}
