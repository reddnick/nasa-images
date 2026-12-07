import { InjectionToken, Type } from '@angular/core';

/**
 * ADR-0015: one slot on the search page's field row, after "Clear history", filled by the app's routes —
 * today with annotations' "Images with polygons" control (annotated-images FR-001). The search page
 * renders it with its `RowExtraDirective` and knows nothing of it: no inputs or outputs cross. The row
 * carries `data-search-row`, which a component in the slot may use as the anchor of a panel under the row
 * (annotated-images FR-005). `null`: nothing is rendered.
 */
export const SEARCH_ROW_EXTRA = new InjectionToken<Type<unknown> | null>('SEARCH_ROW_EXTRA', {
    providedIn: 'root',
    factory: () => null,
});
