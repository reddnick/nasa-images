import { DOCUMENT } from '@angular/common';
import { ApplicationRef, inject } from '@angular/core';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { concatLatestFrom } from '@ngrx/operators';
import { Store } from '@ngrx/store';
import {
    combineLatest,
    defer,
    distinctUntilChanged,
    EMPTY,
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
import { OfflineStore } from '../../../core/offline/offline-store';
import { SwRegistrationGate } from '../../../core/pwa/sw-registration-gate';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { accountActions } from '../../account';
import { AppUpdates } from '../data/app-updates';
import { PlatformStorage } from '../data/platform-storage';
import { TabChannel } from '../data/tab-channel';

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

/** FR-016, spec Edge Cases: another tab's Reload, or a broken version on the device, switches this tab. */
const followOtherTabs = createEffect(
    (channel: TabChannel = inject(TabChannel), updates: AppUpdates = inject(AppUpdates)) => {
        return merge(
            channel.switchRequested$.pipe(map(() => platformActions.switchRequested({ reason: 'other-tab' }))),
            updates.unrecoverable$.pipe(map(() => platformActions.switchRequested({ reason: 'unrecoverable' }))),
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
 * version (FR-014, changed 2026-12-05).
 */
const freezeOnNewerBuild = createEffect(
    (channel: TabChannel = inject(TabChannel), storage: BrowserStorage = inject(BrowserStorage)) => {
        return channel.newerBuild$.pipe(
            tap(() => storage.freeze()),
            map(() => platformActions.switchRequested({ reason: 'other-tab' })),
        );
    },
    { functional: true },
);

/**
 * FR-025: every sign-out, online or offline, and the account's removal (here, or found by the server)
 * empty the saved results and images — object URLs go with them (`OfflineStore.removed`). The same
 * actions make sync remove the account's copy.
 */
const clearSavedContent = createEffect(
    (actions$ = inject(Actions), offline: OfflineStore = inject(OfflineStore)) => {
        return actions$.pipe(
            ofType(accountActions.signedOut, accountActions.accountDeleted, accountActions.sessionLost),
            filter(action => action.type !== accountActions.sessionLost.type || action.reason === 'account-deleted'),
            switchMap(() => defer(() => offline.clear()).pipe(ignoreElements())),
        );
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
    start,
    connection,
    checkForUpdates,
    versionReady,
    dismiss,
    dismissedElsewhere,
    passOnReload,
    followOtherTabs,
    switchWhenIdle,
    announceBuild,
    freezeOnNewerBuild,
};
