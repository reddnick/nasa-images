import { createActionGroup, emptyProps, props } from '@ngrx/store';

import { AppError } from '../../../core/error/app-error';
import { SearchBatch } from '../data/search.models';

/**
 * Events of the search feature (ADR-0002). Named for what happened, not
 * for what should happen; the reducer and the effects decide the rest.
 * Payloads are plain data: `AppError`s dispatched here carry no `cause`.
 */
export const searchActions = createActionGroup({
    source: 'Search',
    events: {
        /** The field's raw text changed; `immediate` skips the typing pause (a picked suggestion). */
        'Input Changed': props<{ raw: string; immediate: boolean }>(),
        'Input Cleared': emptyProps(),
        'Input Too Short': props<{ phrase: string }>(),
        /** A normalised phrase settled and page 1 is wanted (FR-005). */
        'Search Requested': props<{ phrase: string }>(),
        /** A batch from the network; `fetchedAt` (epoch ms) is what PWA FR-007 saves with page 1. */
        'Batch Loaded': props<{ batch: SearchBatch; fetchedAt: number }>(),
        'Batch Failed': props<{ phrase: string; page: number; error: AppError }>(),
        /** The list scrolled near its end (FR-009). */
        'Load More': emptyProps(),
        /** "Try again" on a failed first page (FR-019). */
        Retry: emptyProps(),
        /** "Try again" on a failed later page (FR-019). */
        'Retry Tail': emptyProps(),
        /** FR-007: a search completed with matches — query history listens. */
        'Search Succeeded': props<{ phrase: string; total: number; at: number }>(),
        'Search Empty': props<{ phrase: string; at: number }>(),
        /** FR-023: a row was activated — the annotations feature opens the viewer. */
        'Result Activated': props<{ id: string }>(),
        'Scroll Index Saved': props<{ index: number }>(),
    },
});
