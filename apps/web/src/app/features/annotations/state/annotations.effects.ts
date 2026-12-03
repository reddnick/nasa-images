import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import { debounce, defer, map, merge, Observable, of, tap, timer } from 'rxjs';

import { ANNOTATIONS_CONFIG, AnnotationsConfig } from '../../../core/config/annotations-config.token';
import { PAGE_LEAVE } from '../../../core/lifecycle/page-leave.token';
import { AnnotationsStorage } from '../data/annotations-storage';

import { annotationsActions } from './annotations.actions';
import { selectPersistable } from './annotations.selectors';

/**
 * FR-016: the polygons are restored once, the moment the effects start —
 * before the viewer can open — as an explicit action. Deferred so storage
 * is read on subscription; registered with the search route, where
 * `rootEffectsInit` never arrives (the query-history lesson).
 */
const hydrate = createEffect(
    (storage: AnnotationsStorage = inject(AnnotationsStorage)) => {
        return defer(() => of(annotationsActions.hydrated(storage.load())));
    },
    { functional: true },
);

/**
 * Another tab of the same profile changed the annotations: this one
 * re-hydrates, so moving between tabs never brings deleted polygons back
 * (beyond the plan, as query-history FR-025). Hydration is never written
 * back, so two tabs do not ping-pong.
 */
const sync = createEffect(
    (storage: AnnotationsStorage = inject(AnnotationsStorage)) => {
        return storage.changes().pipe(map(() => annotationsActions.hydrated(storage.load())));
    },
    { functional: true },
);

/**
 * FR-016: every finished gesture is written to the browser profile, a burst
 * once after the pause — or at once when the page is left, so a change right
 * before a reload or a tab close is kept.
 */
const persist = createEffect(
    (
        actions$ = inject(Actions),
        store = inject(Store),
        storage: AnnotationsStorage = inject(AnnotationsStorage),
        config: AnnotationsConfig = inject(ANNOTATIONS_CONFIG),
        leave$: Observable<void> = inject(PAGE_LEAVE),
    ) => {
        return actions$.pipe(
            ofType(
                annotationsActions.polygonAdded,
                annotationsActions.polygonMoved,
                annotationsActions.polygonRotated,
                annotationsActions.polygonRemoved,
                annotationsActions.imageCleared,
                annotationsActions.frameMeasured,
            ),
            debounce(() => merge(timer(config.persistDebounceMs), leave$)),
            concatLatestFrom(() => store.select(selectPersistable)),
            tap(([, snapshot]) => storage.save(snapshot)),
        );
    },
    { functional: true, dispatch: false },
);

export const annotationsEffects = { hydrate, sync, persist };
