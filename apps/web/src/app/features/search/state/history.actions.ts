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
        /**
         * A remembered phrase searched again and found nothing: kept, match count zero (spec Edge
         * Cases); `used` when the user chose it from the suggestions (FR-014, changed 2026-12-03).
         */
        'Matches Lost': props<{ phrase: string; at: number; used: boolean }>(),
        /** The user pressed "Clear history"; the confirmClear effect asks before `cleared` (FR-020). */
        'Clear Requested': emptyProps(),
        Cleared: emptyProps(),
        /**
         * Sync FR-009, FR-011: phrases from the account, applied as given — the account already applied
         * the cap. Persisted like a use, never tracked as a change of this device; `words` derived here.
         */
        'Remote Applied': props<{ upserts: readonly Omit<RememberedQuery, 'words'>[]; removals: readonly string[] }>(),
        /** Sync FR-010: the suggestion panel opened or closed; incoming phrases wait while it is open. */
        'Suggestions Toggled': props<{ open: boolean }>(),
    },
});
