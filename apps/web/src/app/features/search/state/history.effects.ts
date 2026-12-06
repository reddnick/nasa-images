import { inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import {
    debounce,
    defer,
    exhaustMap,
    filter,
    first,
    map,
    merge,
    Observable,
    of,
    startWith,
    switchMap,
    tap,
    timer,
    withLatestFrom,
} from 'rxjs';

import { DeviceCopyGate } from '../../../core/auth/device-copy-gate';
import { HISTORY_CONFIG, HistoryConfig } from '../../../core/config/history-config.token';
import { PAGE_LEAVE } from '../../../core/lifecycle/page-leave.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { LazyDialog } from '../../../shared';
import { HistoryStorage } from '../data/history-storage';
import { normalisePhrase } from '../data/phrase';

import { historyActions } from './history.actions';
import { selectAllEntries, selectStoredEntries, selectSuggestionsOpen } from './history.selectors';
import { searchActions } from './search.actions';
import { selectPhrase } from './search.selectors';

/**
 * FR-021: the history is restored once, the moment the effects of the
 * search route start — before the page renders — as an explicit action,
 * visible in DevTools, instead of a meta-reducer reading storage on the
 * side. Deferred so that storage is read on subscription, not at import.
 */
const hydrate = createEffect(
    (storage: HistoryStorage = inject(HistoryStorage), gate: DeviceCopyGate = inject(DeviceCopyGate)) => {
        // Sync FR-017 (changed 2026-12-04): an account's copy is shown only once sync says it may be.
        return defer(() => gate.whenOpen()).pipe(map(() => historyActions.hydrated({ entries: storage.load() })));
    },
    { functional: true },
);

/**
 * FR-025 (added 2026-12-03): another tab changed the saved history — this
 * one re-hydrates from storage, so moving between tabs never brings removed
 * phrases back or drops new ones. The re-hydration is not written back
 * (persist ignores `hydrated`), so two tabs never ping-pong. A history
 * removed there — an account's copy that left or was hidden at sign-out or
 * session end — is taken away at once, even from an open suggestion panel
 * (sync FR-017, FR-021, SC-010; QA 2026-12-05 BUG 2).
 */
const sync = createEffect(
    (
        storage: HistoryStorage = inject(HistoryStorage),
        suggestionsOpen$: Observable<boolean> = inject(Store).select(selectSuggestionsOpen),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
    ) => {
        // Sync FR-010: the suggestions under the user's eyes never change while they choose; the latest
        // copy is read once the panel closes — and, sync FR-017, once a copy may be shown at all. A
        // removal does not wait for the panel: the phrases it lists may no longer be this device's.
        return storage.changes().pipe(
            switchMap(change =>
                gate
                    .whenOpen()
                    .pipe(
                        switchMap(() =>
                            change === 'removed' ? of(undefined) : suggestionsOpen$.pipe(first(open => !open)),
                        ),
                    ),
            ),
            map(() => historyActions.hydrated({ entries: storage.load() })),
        );
    },
    { functional: true },
);

/**
 * FR-001: only a search that completed with matches is remembered. PWA FR-005: an offline search
 * that shows saved results with matches counts as one; an offline search with nothing saved
 * (`savedBatchMissing`) found nothing because it could not search, and is never remembered (PWA FR-009).
 */
const remember = createEffect(
    (actions$ = inject(Actions), now: () => number = Date.now) => {
        return merge(
            actions$.pipe(
                ofType(searchActions.searchSucceeded),
                map(({ phrase, total, at }) => historyActions.remembered({ phrase, matchCount: total, at })),
            ),
            actions$.pipe(
                ofType(searchActions.savedBatchLoaded),
                filter(({ batch }) => batch.total > 0),
                map(({ batch }) =>
                    historyActions.remembered({ phrase: batch.phrase, matchCount: batch.total, at: now() }),
                ),
            ),
        );
    },
    { functional: true },
);

/**
 * Spec Edge Cases (QA BUG-3): a remembered phrase that now finds nothing is
 * kept with a match count of zero. Phrases that were never remembered are
 * not touched. FR-014 (changed 2026-12-03): when that search came from a
 * suggestion the user chose — the last input was an immediate one for the
 * same phrase — it is a use; a phrase typed by hand is not (FR-001).
 */
const unmatched = createEffect(
    (actions$ = inject(Actions), store = inject(Store)) => {
        const lastPicked$ = actions$.pipe(
            ofType(searchActions.inputChanged),
            map(({ raw, immediate }) => (immediate ? normalisePhrase(raw) : null)),
            startWith(null),
        );
        return actions$.pipe(
            ofType(searchActions.searchEmpty),
            withLatestFrom(lastPicked$),
            concatLatestFrom(() => store.select(selectAllEntries)),
            filter(([[{ phrase }], entries]) => entries.some(entry => entry.phrase === phrase)),
            map(([[{ phrase, at }, picked]]) => historyActions.matchesLost({ phrase, at, used: picked === phrase })),
        );
    },
    { functional: true },
);

/** FR-006: an image opened from a remembered phrase weighs that phrase. */
const weigh = createEffect(
    (actions$ = inject(Actions), store = inject(Store), now: () => number = Date.now) => {
        return actions$.pipe(
            ofType(searchActions.resultActivated),
            concatLatestFrom(() => [store.select(selectPhrase), store.select(selectAllEntries)]),
            filter(([, phrase, entries]) => entries.some(entry => entry.phrase === phrase)),
            map(([, phrase]) => historyActions.imageOpened({ phrase, at: now() })),
        );
    },
    { functional: true },
);

/** FR-021: every change is written to the browser profile, coalesced over the debounce window or flushed on leaving. */
const persist = createEffect(
    (
        actions$ = inject(Actions),
        store = inject(Store),
        storage: HistoryStorage = inject(HistoryStorage),
        config: HistoryConfig = inject(HISTORY_CONFIG),
        leave$: Observable<void> = inject(PAGE_LEAVE),
        gate: DeviceCopyGate = inject(DeviceCopyGate),
        logger: AppLogger = inject(AppLogger),
    ) => {
        // FR-021: a history kept in memory only is said once per run of refusals, not once per write.
        let isSaved = true;
        return actions$.pipe(
            // Sync FR-017: before the copy is shown nothing is written over it.
            filter(() => gate.isOpen),
            ofType(
                historyActions.remembered,
                historyActions.imageOpened,
                historyActions.matchesLost,
                historyActions.removed,
                historyActions.cleared,
                historyActions.remoteApplied,
                historyActions.remoteHeld,
            ),
            // A burst is written once, after the pause — or at once when the page is left, so a remove or
            // a clear right before a reload or a tab close is not lost (QA re-test BUG-1, FR-021).
            debounce(() => merge(timer(config.persistDebounceMs), leave$)),
            // Sync FR-010 (changed 2026-12-04): phrases held back from this tab's display are stored with it.
            concatLatestFrom(() => store.select(selectStoredEntries)),
            tap(([, entries]) => {
                const wasSaved = isSaved;
                isSaved = storage.save(entries);
                if (wasSaved && !isSaved) {
                    logger.warn('The query history could not be saved in this browser; it is kept for this page only');
                }
            }),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * FR-020: the whole history goes only after a yes. The dialog is opened
 * here, not in the page (apps/web/CLAUDE.md: effects are the only place
 * that calls a dialog); a second request while the question is open is
 * ignored.
 */
const confirmClear = createEffect(
    (actions$ = inject(Actions), dialog: Pick<LazyDialog, 'confirm'> = inject(LazyDialog)) => {
        return actions$.pipe(
            ofType(historyActions.clearRequested),
            exhaustMap(() =>
                dialog.confirm({
                    title: 'Clear the search history?',
                    message: 'Every remembered phrase is forgotten on this device.',
                    confirmLabel: 'Clear',
                }),
            ),
            filter(confirmed => confirmed),
            map(() => historyActions.cleared()),
        );
    },
    { functional: true },
);

/**
 * Registered on the search route next to the typeahead's effects (ADR-0002):
 * the route's injector is created before the page, so the history is
 * restored before the first keystroke (FR-021), and nothing of the history
 * — storage, schema, dialog — reaches the initial bundle.
 */
export const historyEffects = { hydrate, sync, remember, unmatched, weigh, persist, confirmClear };
