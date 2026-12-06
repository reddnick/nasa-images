import { DOCUMENT } from '@angular/common';
import { ApplicationRef, inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import {
    combineLatest,
    concatMap,
    defer,
    distinctUntilChanged,
    EMPTY,
    exhaustMap,
    filter,
    first,
    fromEvent,
    ignoreElements,
    map,
    merge,
    Observable,
    of,
    switchMap,
    take,
    tap,
    timer,
} from 'rxjs';

import { NETWORK_ONLINE } from '../../../core/lifecycle/online.token';
import { PAGE_RELOAD } from '../../../core/lifecycle/page-reload.token';
import { WHEN_IDLE } from '../../../core/lifecycle/when-idle.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { OfflineStore } from '../../../core/offline/offline-store';
import { SwRegistrationGate } from '../../../core/pwa/sw-registration-gate';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { accountActions } from '../../account';
import { AppUpdates } from '../data/app-updates';
import { PlatformStorage } from '../data/platform-storage';
import { SwitchGuard } from '../data/switch-guard';
import { TabChannel } from '../data/tab-channel';
import { WorkerHealth } from '../data/worker-health';

import { platformActions } from './platform.actions';
import { selectIsOnline, selectUpdateBlocked, selectUpdateState } from './platform.selectors';

/** FR-013: the app's own check for a new version, once an hour while it stays open. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** FR-020: whether this browser runs the worker — nothing about updates is shown without it. */
const start = createEffect(
    (updates: AppUpdates = inject(AppUpdates)) => {
        return defer(() => of(platformActions.started({ isSupported: updates.isEnabled })));
    },
    { functional: true },
);

/** FR-019: the browser's connection, as it changes. */
const connection = createEffect(
    (online$: Observable<boolean> = inject(NETWORK_ONLINE)) => {
        return online$.pipe(map(online => platformActions.connectionChanged({ online })));
    },
    { functional: true },
);

/**
 * FR-013: check at start and then once an hour, only while online — offline the app starts no check of
 * its own. The worker's own check on navigation cannot be switched off; offline it fails on the device.
 */
const checkForUpdates = createEffect(
    (
        store = inject(Store),
        updates: AppUpdates = inject(AppUpdates),
        gateOpened$: Observable<void> = inject(SwRegistrationGate).opened$,
    ) => {
        if (!updates.isEnabled) return EMPTY;
        // Once the gate is open: the first check never competes with the first page (FR-003).
        return gateOpened$.pipe(
            switchMap(() => timer(0, UPDATE_CHECK_INTERVAL_MS)),
            concatLatestFrom(() => store.select(selectIsOnline)),
            filter(([, isOnline]) => isOnline),
            switchMap(() => defer(() => updates.check()).pipe(ignoreElements())),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * QA 2026-12-06 re-test BUG 1 (spec Edge Cases, changed 2026-12-06): with the connection there, at start —
 * once the gate is open — and with each hourly check, a worker that stays degraded after a failed install is
 * installed afresh, so the visit that finds it makes the app ready offline. Without the worker, nothing.
 */
const recoverDegradedWorker = createEffect(
    (
        store = inject(Store),
        updates: AppUpdates = inject(AppUpdates),
        health: WorkerHealth = inject(WorkerHealth),
        gateOpened$: Observable<void> = inject(SwRegistrationGate).opened$,
    ) => {
        if (!updates.isEnabled) return EMPTY;
        return gateOpened$.pipe(
            switchMap(() => timer(0, UPDATE_CHECK_INTERVAL_MS)),
            concatLatestFrom(() => store.select(selectIsOnline)),
            filter(([, isOnline]) => isOnline),
            exhaustMap(() =>
                defer(() => health.isDegraded()).pipe(
                    filter(Boolean),
                    concatMap(() => defer(() => health.reinstall())),
                ),
            ),
            ignoreElements(),
        );
    },
    { functional: true, dispatch: false },
);

/** FR-014: a ready version shows the notice, unless its notice was dismissed before. */
const versionReady = createEffect(
    (updates: AppUpdates = inject(AppUpdates), storage: PlatformStorage = inject(PlatformStorage)) => {
        return updates.ready$.pipe(
            map(version =>
                version === storage.dismissedVersion()
                    ? platformActions.versionAlreadyDismissed({ version })
                    : platformActions.versionReady({ version }),
            ),
        );
    },
    { functional: true },
);

/** QA 2026-12-06 BUG 3: the version the server serves, as each check finds it — a notice may be out of date. */
const versionServed = createEffect(
    (updates: AppUpdates = inject(AppUpdates)) => {
        return updates.served$.pipe(map(version => platformActions.versionServed({ version })));
    },
    { functional: true },
);

/** FR-014: a dismissed notice does not come back for that version, in this tab or a later one. */
const dismiss = createEffect(
    (actions$ = inject(Actions), store = inject(Store), storage: PlatformStorage = inject(PlatformStorage)) => {
        return actions$.pipe(
            ofType(platformActions.noticeDismissed),
            concatLatestFrom(() => store.select(selectUpdateState)),
            tap(([, update]) => {
                if (update.status === 'dismissed') storage.dismiss(update.version);
            }),
            ignoreElements(),
        );
    },
    { functional: true, dispatch: false },
);

/** FR-014: another tab dismissed the notice — this one hides it too. */
const dismissedElsewhere = createEffect(
    (storage: PlatformStorage = inject(PlatformStorage)) => {
        return storage.dismissedElsewhere$.pipe(map(version => platformActions.noticeDismissedElsewhere({ version })));
    },
    { functional: true },
);

/** FR-014, FR-016: Reload in this tab switches the other tabs as well. */
const passOnReload = createEffect(
    (actions$ = inject(Actions), channel: TabChannel = inject(TabChannel)) => {
        return actions$.pipe(
            ofType(platformActions.reloadClicked),
            tap(() => channel.requestSwitch()),
            ignoreElements(),
        );
    },
    { functional: true, dispatch: false },
);

/**
 * QA 2026-12-06 BUG 3: a switch this tab already made on its own for `toward`, from this very build, brought
 * it back to the same build — the worker has nothing newer for it, and reloading again would never end. Said
 * once and not made; otherwise recorded, then made.
 */
function guarded<T>(
    guard: SwitchGuard,
    logger: AppLogger,
    toward: (value: T) => string,
): (source: Observable<T>) => Observable<T> {
    return source =>
        source.pipe(
            filter(value => {
                const target = toward(value);
                if (!guard.hasLeftFor(target)) return true;
                logger.warn('A switch of version this tab already made brought it back; it is not made again', {
                    toward: target,
                });
                return false;
            }),
            tap(value => guard.leaving(toward(value))),
        );
}

/** FR-016, spec Edge Cases: another tab's Reload, or a broken version on the device, switches this tab. */
const followOtherTabs = createEffect(
    (
        channel: TabChannel = inject(TabChannel),
        updates: AppUpdates = inject(AppUpdates),
        guard: SwitchGuard = inject(SwitchGuard),
        logger: AppLogger = inject(AppLogger),
    ) => {
        return merge(
            channel.switchRequested$.pipe(
                guarded(guard, logger, () => 'switch'),
                map(() => platformActions.switchRequested({ reason: 'other-tab' })),
            ),
            updates.unrecoverable$.pipe(
                guarded(guard, logger, () => 'unrecoverable'),
                map(() => platformActions.switchRequested({ reason: 'unrecoverable' })),
            ),
        );
    },
    { functional: true },
);

/**
 * FR-014, FR-015, FR-016: a switching tab reloads as soon as no gesture, open suggestion list, account
 * form or held account records are in progress — once. The reload is a navigation, and the worker hands
 * it the newest version.
 */
const switchWhenIdle = createEffect(
    (store = inject(Store), reload: () => void = inject(PAGE_RELOAD)) => {
        return store.select(selectUpdateState).pipe(
            map(update => update.status === 'switching'),
            distinctUntilChanged(),
            filter(Boolean),
            take(1),
            switchMap(() =>
                store.select(selectUpdateBlocked).pipe(
                    filter(isBlocked => !isBlocked),
                    take(1),
                ),
            ),
            tap(() => reload()),
            ignoreElements(),
        );
    },
    { functional: true, dispatch: false },
);

/** FR-016: this tab's build, told to the others at start. */
const announceBuild = createEffect(
    (channel: TabChannel = inject(TabChannel)) => {
        return defer(() => {
            channel.announce();
            return EMPTY;
        });
    },
    { functional: true, dispatch: false },
);

/**
 * FR-016: a newer build runs in another tab — this tab stops writing what that build stores at once,
 * then switches when idle. This is also how old tabs follow a new tab the worker started on the newest
 * version (FR-014, changed 2026-12-05). QA 2026-12-06 BUG 3: a newer build this tab already reloaded for,
 * and was not given, cannot be reached — the worker serves an older one now, as after a release withdrawn.
 * This tab is then the newest the device runs: it says so and goes on, unfrozen, instead of reloading again.
 */
const freezeOnNewerBuild = createEffect(
    (
        channel: TabChannel = inject(TabChannel),
        storage: BrowserStorage = inject(BrowserStorage),
        guard: SwitchGuard = inject(SwitchGuard),
        logger: AppLogger = inject(AppLogger),
    ) => {
        return channel.newerBuild$.pipe(
            filter(build => {
                if (!guard.hasLeftFor(build.id)) return true;
                logger.warn('A newer build seen on this device cannot be reached; this tab stays on its own', {
                    build: build.id,
                });
                channel.recordAsNewest();
                return false;
            }),
            tap(build => {
                guard.leaving(build.id);
                storage.freeze();
            }),
            map(() => platformActions.switchRequested({ reason: 'other-tab' })),
        );
    },
    { functional: true },
);

/** The session ends that remove the account's copy from the device — sync's `reconcile` — clear saved content too. */
const ENDED_BY_ABSENCE: ReadonlySet<string> = new Set(['account-deleted', 'signed-out-elsewhere', 'deleted-elsewhere']);

type SessionEnd =
    | ReturnType<typeof accountActions.signedOut>
    | ReturnType<typeof accountActions.accountDeleted>
    | ReturnType<typeof accountActions.sessionLost>
    | ReturnType<typeof accountActions.sessionAbsent>;

function clearsSavedContent(action: SessionEnd): boolean {
    switch (action.type) {
        case accountActions.signedOut.type:
            return true;
        // Accounts FR-016: deleted with the email, the device keeps its data — and its saved content with it.
        case accountActions.accountDeleted.type:
            return action.way === 'password';
        case accountActions.sessionLost.type:
            return action.reason === 'account-deleted';
        case accountActions.sessionAbsent.type:
            return ENDED_BY_ABSENCE.has(action.reason);
    }
}

/** One clear of the saved content; a failure is logged and owed to the next start (FR-025, FR-027). */
function clearOrOwe(
    offline: OfflineStore,
    storage: PlatformStorage,
    logger: AppLogger,
    trigger: string,
): Observable<never> {
    return defer(() => offline.clear()).pipe(
        tap(isCleared => {
            if (isCleared) {
                storage.settleClearOwed();
                return;
            }
            storage.markClearOwed();
            logger.warn('Saved content could not be cleared after the session ended; the next start tries again', {
                trigger,
            });
        }),
        ignoreElements(),
    );
}

/**
 * FR-025: every sign-out, online or offline, and every end of the session that removes the account's copy
 * (deleted here with the password, or the server or another tab finding the account deleted or signed out)
 * empties the saved results and images — object URLs go with them (`OfflineStore.removed`). A deletion
 * confirmed with the email keeps the device's data and so its saved content (accounts FR-016), as sync does.
 */
const clearSavedContent = createEffect(
    (
        actions$ = inject(Actions),
        offline: OfflineStore = inject(OfflineStore),
        storage: PlatformStorage = inject(PlatformStorage),
        logger: AppLogger = inject(AppLogger),
    ) => {
        return actions$.pipe(
            ofType(
                accountActions.signedOut,
                accountActions.accountDeleted,
                accountActions.sessionLost,
                accountActions.sessionAbsent,
            ),
            filter(clearsSavedContent),
            // One at a time, each to its end: every outcome decides whether a clear is still owed.
            concatMap(action => clearOrOwe(offline, storage, logger, action.type)),
        );
    },
    { functional: true, dispatch: false },
);

/** FR-025: a clear that failed in an earlier session is done at start, before anything else is trusted. */
const clearOwedSavedContent = createEffect(
    (
        offline: OfflineStore = inject(OfflineStore),
        storage: PlatformStorage = inject(PlatformStorage),
        logger: AppLogger = inject(AppLogger),
    ) => {
        return defer(() => (storage.isClearOwed() ? clearOrOwe(offline, storage, logger, 'start') : EMPTY));
    },
    { functional: true, dispatch: false },
);

/** The window's `load` has fired — now, or once it does. */
function windowLoaded(document: Document): Observable<unknown> {
    const view = document.defaultView;
    if (document.readyState === 'complete' || !view) return of(undefined);
    return fromEvent(view, 'load').pipe(first());
}

/**
 * FR-003, SC-002: the worker registers — and prefetches the whole app — only once the first page is drawn
 * with nothing in flight (`ApplicationRef.isStable`: a first batch loading is a pending task), the window
 * has loaded, and then at the browser's next idle moment.
 */
const openRegistrationGate = createEffect(
    (
        appRef: Pick<ApplicationRef, 'isStable'> = inject(ApplicationRef),
        document: Document = inject(DOCUMENT),
        gate: Pick<SwRegistrationGate, 'open'> = inject(SwRegistrationGate),
        whenIdle: (task: () => void) => () => void = inject(WHEN_IDLE),
    ) => {
        return combineLatest([appRef.isStable.pipe(filter(Boolean), first()), windowLoaded(document)]).pipe(
            switchMap(() => new Observable<void>(subscriber => whenIdle(() => subscriber.next()))),
            first(),
            tap(() => gate.open()),
            ignoreElements(),
        );
    },
    { functional: true, dispatch: false },
);

export const platformEffects = {
    openRegistrationGate,
    clearSavedContent,
    clearOwedSavedContent,
    start,
    connection,
    checkForUpdates,
    recoverDegradedWorker,
    versionReady,
    versionServed,
    dismiss,
    dismissedElsewhere,
    passOnReload,
    followOtherTabs,
    switchWhenIdle,
    announceBuild,
    freezeOnNewerBuild,
};
