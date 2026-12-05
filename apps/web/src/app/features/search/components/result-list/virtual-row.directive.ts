import { computed, Directive, input } from '@angular/core';

/** FR-013: one row of the virtual list, placed at its absolute index inside `VirtualRowsDirective`. */
@Directive({
    selector: '[appVirtualRow]',
    host: {
        class: 'absolute inset-x-0',
        '[style.top.px]': 'top()',
    },
})
export class VirtualRowDirective {
    /** The row's index in the whole list. */
    readonly appVirtualRow = input.required<number>();
    readonly rowHeight = input.required<number>();

    protected readonly top = computed(() => this.appVirtualRow() * this.rowHeight());
}
