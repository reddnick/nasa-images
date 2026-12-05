import { ListRange } from '@angular/cdk/collections';
import { computed, Directive, input } from '@angular/core';

/**
 * FR-013 without layout shifts — the container of the virtual list's rows.
 *
 * The CDK moves the rendered rows with a transform on its content wrapper, and
 * Chrome's layout-shift tracker ignores transform changes: when the range
 * advanced, the rows left in place moved up one slot in layout while the
 * wrapper's transform moved them back, so nothing moved on screen but every
 * recycle was reported as a shift (CLS 34 over 500 rows). Each row is instead
 * placed once at its absolute index (`VirtualRowDirective`), and this
 * container cancels the wrapper's offset with the opposite transform, so a
 * row's layout never changes while it lives. Its height is that of the
 * rendered rows, so the wrapper is as tall as before.
 */
@Directive({
    selector: '[appVirtualRows]',
    host: {
        class: 'relative block',
        '[style.height.px]': 'height()',
        '[style.transform]': 'transform()',
    },
})
export class VirtualRowsDirective {
    /** The CDK's rendered range. */
    readonly appVirtualRows = input.required<ListRange>();
    readonly rowHeight = input.required<number>();

    protected readonly height = computed(() => {
        const { start, end } = this.appVirtualRows();
        return (end - start) * this.rowHeight();
    });
    protected readonly transform = computed(() => `translateY(${-this.appVirtualRows().start * this.rowHeight()}px)`);
}
