import { createActionGroup, emptyProps, props } from '@ngrx/store';

import { RememberedQuery } from '../data/history.models';

/** Events of the query history (ADR-0002, query-history plan § Actions). */
export const historyActions = createActionGroup({
    source: 'History',
    events: {
        /** Restored from the browser profile at start-up (FR-021). */
        Hydrated: props<{ entries: readonly RememberedQuery[] }>(),
        /** A search completed with matches (FR-001). */
        Remembered: props<{ phrase: string; matchCount: number; at: number }>(),
        /** An image was opened from the current phrase (FR-006). */
        'Image Opened': props<{ phrase: string; at: number }>(),
        Removed: props<{ phrase: string }>(),
        /** The user pressed "Clear history"; the confirmClear effect asks before `cleared` (FR-020). */
        'Clear Requested': emptyProps(),
        Cleared: emptyProps(),
    },
});
