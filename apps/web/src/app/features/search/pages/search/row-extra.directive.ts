import { Directive, inject, ViewContainerRef } from '@angular/core';

import { SEARCH_ROW_EXTRA } from '../../../../core/ui/search-row-extra.token';

/**
 * ADR-0015: renders what the routes put in the search row's slot, in place — on the prebuilt page and in
 * the browser alike. A directive of its own rather than `NgComponentOutlet`, which drags its module of
 * `@angular/common` into the initial bundle (+5 kB raw).
 */
@Directive({ selector: '[appRowExtra]' })
export class RowExtraDirective {
    constructor() {
        const extra = inject(SEARCH_ROW_EXTRA);
        if (extra) inject(ViewContainerRef).createComponent(extra);
    }
}
