import { TestBed } from '@angular/core/testing';
import { Action, Store } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { NEVER, of, Subject } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { AppBuild } from '../../../core/config/app-version.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { OfflineStore } from '../../../core/offline/offline-store';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { accountActions } from '../../account';
import { AppUpdates } from '../data/app-updates';
import { PlatformStorage } from '../data/platform-storage';
import { SwitchGuard } from '../data/switch-guard';
import { TabChannel } from '../data/tab-channel';
import { WorkerHealth } from '../data/worker-health';

import { platformActions } from './platform.actions';
import { platformEffects, UPDATE_CHECK_INTERVAL_MS } from './platform.effects';
import { selectIsOnline, selectUpdateBlocked, selectUpdateState } from './platform.selectors';

const NEW: AppBuild = { id: 'b2', builtAt: '2026-12-06T10:00:00Z' };

/** A tab that never switched on its own before this load: every switch goes ahead, and is recorded. */
function freshGuard(): SwitchGuard & { leaving: ReturnType<typeof vi.fn> } {
    return { hasLeftFor: vi.fn(() => false), leaving: vi.fn() } as unknown as SwitchGuard & {
        leaving: ReturnType<typeof vi.fn>;
    };
}

const QUIET_LOGGER = { warn: vi.fn(), error: vi.fn() } as unknown as AppLogger;

describe('platform effects', () => {
    let scheduler: TestScheduler;
    let store: MockStore;

    beforeEach(() => {
        scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));
        TestBed.configureTestingModule({ providers: [provideMockStore()] });
        store = TestBed.inject(MockStore);
    });

    afterEach(() => store.resetSelectors());

    it('FR-020: says at start whether the worker runs in this browser', () => {
        scheduler.run(({ expectObservable }) => {
            const updates = { isEnabled: true } as unknown as AppUpdates;
            expectObservable(platformEffects.start(updates)).toBe('(s|)', {
                s: platformActions.started({ isSupported: true }),
            });
        });
    });

    it("FR-019: follows the browser's connection", () => {
        scheduler.run(({ hot, expectObservable }) => {
            expectObservable(platformEffects.connection(hot('t-f', { t: true, f: false }))).toBe('t-f', {
                t: platformActions.connectionChanged({ online: true }),
                f: platformActions.connectionChanged({ online: false }),
            });
        });
    });

    it('FR-013: checks at start and then once an hour, never while offline', () => {
        store.overrideSelector(selectIsOnline, true);
        scheduler.run(({ expectObservable }) => {
            const check = vi.fn(() => Promise.resolve(false));
            const updates = { isEnabled: true, check } as unknown as AppUpdates;
            expectObservable(
                platformEffects.checkForUpdates(store as Store, updates, of(undefined)),
                `^ ${3 * UPDATE_CHECK_INTERVAL_MS - 1}ms !`,
            ).toBe('');
            scheduler.flush();
            expect(check).toHaveBeenCalledTimes(3);
        });
        store.overrideSelector(selectIsOnline, false);
        store.refreshState();
        scheduler.run(({ expectObservable }) => {
            const check = vi.fn(() => Promise.resolve(false));
            const updates = { isEnabled: true, check } as unknown as AppUpdates;
            expectObservable(
                platformEffects.checkForUpdates(store as Store, updates, of(undefined)),
                `^ ${2 * UPDATE_CHECK_INTERVAL_MS}ms !`,
            ).toBe('');
            scheduler.flush();
            expect(check).not.toHaveBeenCalled();
        });
    });

    describe('a degraded worker (QA 2026-12-06 re-test BUG 1)', () => {
        // The first check waits for `timer(0)`, then for the state page's promises.
        const settle = async (): Promise<void> => {
            await new Promise(resolve => setTimeout(resolve, 0));
            for (let i = 0; i < 5; i++) await Promise.resolve();
        };
        const healthOf = (isDegraded: boolean): WorkerHealth & { reinstall: ReturnType<typeof vi.fn> } =>
            ({
                isDegraded: vi.fn(() => Promise.resolve(isDegraded)),
                reinstall: vi.fn(() => Promise.resolve()),
            }) as unknown as WorkerHealth & { reinstall: ReturnType<typeof vi.fn> };
        const ENABLED = { isEnabled: true } as unknown as AppUpdates;

        it('QA 2026-12-06 re-test BUG 1: online, once the gate opens, a degraded worker is installed afresh', async () => {
            store.overrideSelector(selectIsOnline, true);
            const health = healthOf(true);
            const gate = new Subject<void>();
            const subscription = platformEffects
                .recoverDegradedWorker(store as Store, ENABLED, health, gate)
                .subscribe();
            await settle();
            expect(health.reinstall).not.toHaveBeenCalled();
            gate.next();
            await settle();
            expect(health.reinstall).toHaveBeenCalledTimes(1);
            subscription.unsubscribe();
        });

        it('QA 2026-12-06 re-test BUG 1: a healthy worker is left alone; offline, or without the worker, nothing is asked', async () => {
            store.overrideSelector(selectIsOnline, true);
            const healthy = healthOf(false);
            const first = platformEffects
                .recoverDegradedWorker(store as Store, ENABLED, healthy, of(undefined))
                .subscribe();
            await settle();
            first.unsubscribe();
            expect(healthy.isDegraded).toHaveBeenCalledTimes(1);
            expect(healthy.reinstall).not.toHaveBeenCalled();

            store.overrideSelector(selectIsOnline, false);
            store.refreshState();
            const offline = healthOf(true);
            const second = platformEffects
                .recoverDegradedWorker(store as Store, ENABLED, offline, of(undefined))
                .subscribe();
            await settle();
            second.unsubscribe();
            expect(offline.isDegraded).not.toHaveBeenCalled();

            const off = healthOf(true);
            const disabled = { isEnabled: false } as unknown as AppUpdates;
            const third = platformEffects
                .recoverDegradedWorker(store as Store, disabled, off, of(undefined))
                .subscribe();
            await settle();
            third.unsubscribe();
            expect(off.isDegraded).not.toHaveBeenCalled();
        });
    });

    it('FR-014: a ready version shows the notice, unless its notice was dismissed before', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const updates = { ready$: hot('a-b', { a: 'v1', b: 'v2' }) } as unknown as AppUpdates;
            const storage = { dismissedVersion: () => 'v1' } as unknown as PlatformStorage;
            expectObservable(platformEffects.versionReady(updates, storage)).toBe('a-b', {
                a: platformActions.versionAlreadyDismissed({ version: 'v1' }),
                b: platformActions.versionReady({ version: 'v2' }),
            });
        });
    });

    it('FR-014: a dismissal is remembered for that version, and other tabs hide their notice', () => {
        store.overrideSelector(selectUpdateState, { status: 'dismissed', version: 'v2' });
        scheduler.run(({ hot, expectObservable }) => {
            const dismiss = vi.fn();
            const storage = { dismiss, dismissedElsewhere$: hot('--e', { e: 'v3' }) } as unknown as PlatformStorage;
            const actions$ = hot('d', { d: platformActions.noticeDismissed() });
            expectObservable(platformEffects.dismiss(actions$, store as Store, storage)).toBe('');
            expectObservable(platformEffects.dismissedElsewhere(storage)).toBe('--e', {
                e: platformActions.noticeDismissedElsewhere({ version: 'v3' }),
            });
            scheduler.flush();
            expect(dismiss).toHaveBeenCalledWith('v2');
        });
    });

    it("FR-014, FR-016: Reload asks the other tabs to switch; another tab's Reload or a broken version switches this one", () => {
        scheduler.run(({ hot, expectObservable }) => {
            const requestSwitch = vi.fn();
            const channel = { requestSwitch, switchRequested$: hot('-s', { s: undefined }) } as unknown as TabChannel;
            const updates = { unrecoverable$: hot('--u', { u: undefined }) } as unknown as AppUpdates;
            const actions$ = hot('r', { r: platformActions.reloadClicked() });
            expectObservable(platformEffects.passOnReload(actions$, channel)).toBe('');
            const guard = freshGuard();
            expectObservable(platformEffects.followOtherTabs(channel, updates, guard, QUIET_LOGGER)).toBe('-ou', {
                o: platformActions.switchRequested({ reason: 'other-tab' }),
                u: platformActions.switchRequested({ reason: 'unrecoverable' }),
            });
            scheduler.flush();
            expect(requestSwitch).toHaveBeenCalledTimes(1);
            expect(guard.leaving.mock.calls).toEqual([['switch'], ['unrecoverable']]);
        });
    });

    it('QA 2026-12-06 BUG 3: a switch this tab already made on its own, which brought it back, is not made again', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const channel = {
                requestSwitch: vi.fn(),
                switchRequested$: hot('-s', { s: undefined }),
            } as unknown as TabChannel;
            const updates = { unrecoverable$: hot('--u', { u: undefined }) } as unknown as AppUpdates;
            const guard = { hasLeftFor: vi.fn(() => true), leaving: vi.fn() } as unknown as SwitchGuard;
            const logger = { warn: vi.fn(), error: vi.fn() };
            expectObservable(
                platformEffects.followOtherTabs(channel, updates, guard, logger as unknown as AppLogger),
            ).toBe('');
            scheduler.flush();
            expect(logger.warn).toHaveBeenCalledTimes(2);
        });
    });

    it('FR-015, FR-016: a switching tab reloads only once nothing of FR-015 is in progress, and only once', () => {
        const switching = store.overrideSelector(selectUpdateState, { status: 'current' });
        const blocked = store.overrideSelector(selectUpdateBlocked, true);
        const reload = vi.fn();
        platformEffects.switchWhenIdle(store as Store, reload).subscribe();

        switching.setResult({ status: 'switching', reason: 'reload' });
        store.refreshState();
        expect(reload).not.toHaveBeenCalled();

        blocked.setResult(false);
        store.refreshState();
        expect(reload).toHaveBeenCalledTimes(1);

        blocked.setResult(true);
        store.refreshState();
        blocked.setResult(false);
        store.refreshState();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('FR-016: each tab announces its build at start', () => {
        const announce = vi.fn();
        platformEffects.announceBuild({ announce } as unknown as TabChannel).subscribe();
        expect(announce).toHaveBeenCalledTimes(1);
    });

    it("FR-016: hearing of a newer build freezes this tab's storage writes at once, then switches it when idle", () => {
        scheduler.run(({ hot, expectObservable }) => {
            const freeze = vi.fn();
            const channel = { newerBuild$: hot('-n', { n: NEW }) } as unknown as TabChannel;
            const guard = freshGuard();
            expectObservable(
                platformEffects.freezeOnNewerBuild(
                    channel,
                    { freeze } as unknown as BrowserStorage,
                    guard,
                    QUIET_LOGGER,
                ),
            ).toBe('-s', { s: platformActions.switchRequested({ reason: 'other-tab' }) });
            scheduler.flush();
            expect(freeze).toHaveBeenCalledTimes(1);
            expect(guard.leaving).toHaveBeenCalledWith('b2');
        });
    });

    it('QA 2026-12-06 BUG 3: a newer build this tab already reloaded for, and was not given, is not followed again — no loop', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const freeze = vi.fn();
            const recordAsNewest = vi.fn();
            const channel = { newerBuild$: hot('-n', { n: NEW }), recordAsNewest } as unknown as TabChannel;
            const guard = { hasLeftFor: vi.fn(() => true), leaving: vi.fn() } as unknown as SwitchGuard;
            const logger = { warn: vi.fn(), error: vi.fn() };
            expectObservable(
                platformEffects.freezeOnNewerBuild(
                    channel,
                    { freeze } as unknown as BrowserStorage,
                    guard,
                    logger as unknown as AppLogger,
                ),
            ).toBe('');
            scheduler.flush();
            expect(freeze).not.toHaveBeenCalled();
            expect(recordAsNewest).toHaveBeenCalledTimes(1);
            expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/cannot be reached/i), { build: 'b2' });
        });
    });

    it('QA 2026-12-06 BUG 3: the version the server serves is told to the notice', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const updates = { served$: hot('-a', { a: 'v1' }) } as unknown as AppUpdates;
            expectObservable(platformEffects.versionServed(updates)).toBe('-s', {
                s: platformActions.versionServed({ version: 'v1' }),
            });
        });
    });

    it('FR-003, FR-013: no check before the registration gate opens', () => {
        store.overrideSelector(selectIsOnline, true);
        scheduler.run(({ expectObservable }) => {
            const check = vi.fn(() => Promise.resolve(false));
            const updates = { isEnabled: true, check } as unknown as AppUpdates;
            expectObservable(platformEffects.checkForUpdates(store as Store, updates, NEVER), '^ 10ms !').toBe('');
            scheduler.flush();
            expect(check).not.toHaveBeenCalled();
        });
    });

    it('FR-020: without the worker the effects that need it stay silent', () => {
        scheduler.run(({ expectObservable }) => {
            const updates = {
                isEnabled: false,
                check: vi.fn(),
                ready$: NEVER,
                unrecoverable$: NEVER,
            } as unknown as AppUpdates;
            store.overrideSelector(selectIsOnline, true);
            expectObservable(platformEffects.checkForUpdates(store as Store, updates, of(undefined)), '^ 10ms !').toBe(
                '|',
            );
            expectObservable(
                platformEffects.versionReady(updates, { dismissedVersion: () => null } as unknown as PlatformStorage),
            ).toBe('');
            scheduler.flush();
            expect(updates.check).not.toHaveBeenCalled();
        });
    });

    describe('clearing saved content (FR-025)', () => {
        const storageMock = (): {
            markClearOwed: ReturnType<typeof vi.fn>;
            settleClearOwed: ReturnType<typeof vi.fn>;
            isClearOwed: ReturnType<typeof vi.fn>;
        } => ({ markClearOwed: vi.fn(), settleClearOwed: vi.fn(), isClearOwed: vi.fn(() => false) });
        const logger = (): { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> } => ({
            warn: vi.fn(),
            error: vi.fn(),
        });

        it.each([
            ['a sign-out, online or offline', accountActions.signedOut()],
            ['a deletion here confirmed with the password', accountActions.accountDeleted({ way: 'password' })],
            [
                'a session the server says belongs to a deleted account',
                accountActions.sessionLost({ reason: 'account-deleted' }),
            ],
            [
                'a session check finding the account deleted',
                accountActions.sessionAbsent({ reason: 'account-deleted' }),
            ],
            [
                'a session check after a sign-out in another tab',
                accountActions.sessionAbsent({ reason: 'signed-out-elsewhere' }),
            ],
            [
                'a session check after a deletion in another tab',
                accountActions.sessionAbsent({ reason: 'deleted-elsewhere' }),
            ],
        ])('FR-025: %s clears the saved results and images', (_case, action) => {
            scheduler.run(({ hot, expectObservable }) => {
                const clear = vi.fn(() => Promise.resolve(true));
                const storage = storageMock();
                expectObservable(
                    platformEffects.clearSavedContent(
                        hot('a', { a: action }),
                        { clear } as unknown as OfflineStore,
                        storage as unknown as PlatformStorage,
                        logger() as unknown as AppLogger,
                    ),
                ).toBe('');
                scheduler.flush();
                expect(clear).toHaveBeenCalledTimes(1);
            });
        });

        it.each([
            [
                'a deletion confirmed with the email (the device keeps its data, accounts FR-016)',
                accountActions.accountDeleted({ way: 'email' }),
            ],
            ['an expired session', accountActions.sessionLost({ reason: 'session-expired' })],
            ['a check that finds nobody signed in', accountActions.sessionAbsent({ reason: 'none' })],
            ['a check that finds the session expired', accountActions.sessionAbsent({ reason: 'session-expired' })],
        ])('FR-025: %s keeps the saved content, as sync keeps the copy', (_case, action) => {
            scheduler.run(({ hot, expectObservable }) => {
                const clear = vi.fn(() => Promise.resolve(true));
                expectObservable(
                    platformEffects.clearSavedContent(
                        hot('a', { a: action }),
                        { clear } as unknown as OfflineStore,
                        storageMock() as unknown as PlatformStorage,
                        logger() as unknown as AppLogger,
                    ),
                ).toBe('');
                scheduler.flush();
                expect(clear).not.toHaveBeenCalled();
            });
        });

        it('FR-025, FR-027: a clear that fails is logged and owed to the next start; one that succeeds settles the debt', async () => {
            const storage = storageMock();
            const log = logger();
            const results = [false, true];
            const clear = vi.fn(() => Promise.resolve(results.shift() ?? true));
            const actions$ = new Subject<Action>();
            platformEffects
                .clearSavedContent(
                    actions$,
                    { clear } as unknown as OfflineStore,
                    storage as unknown as PlatformStorage,
                    log as unknown as AppLogger,
                )
                .subscribe();

            actions$.next(accountActions.signedOut());
            await vi.waitFor(() => expect(storage.markClearOwed).toHaveBeenCalledTimes(1));
            expect(log.warn).toHaveBeenCalledWith(expect.stringMatching(/could not be cleared/i), {
                trigger: accountActions.signedOut.type,
            });

            actions$.next(accountActions.signedOut());
            await vi.waitFor(() => expect(storage.settleClearOwed).toHaveBeenCalledTimes(1));
        });

        it('FR-025: a clear owed from an earlier session is done at start; still failing, it stays owed', async () => {
            const storage = { ...storageMock(), isClearOwed: vi.fn(() => true) };
            const log = logger();
            const clear = vi.fn(() => Promise.resolve(true));
            platformEffects
                .clearOwedSavedContent(
                    { clear } as unknown as OfflineStore,
                    storage as unknown as PlatformStorage,
                    log as unknown as AppLogger,
                )
                .subscribe();
            await vi.waitFor(() => expect(storage.settleClearOwed).toHaveBeenCalledTimes(1));

            const failing = { ...storageMock(), isClearOwed: vi.fn(() => true) };
            platformEffects
                .clearOwedSavedContent(
                    { clear: vi.fn(() => Promise.resolve(false)) } as unknown as OfflineStore,
                    failing as unknown as PlatformStorage,
                    log as unknown as AppLogger,
                )
                .subscribe();
            await vi.waitFor(() => expect(log.warn).toHaveBeenCalled());
            expect(failing.settleClearOwed).not.toHaveBeenCalled();
        });

        it('FR-025: with nothing owed, nothing is cleared at start', () => {
            const clear = vi.fn();
            platformEffects
                .clearOwedSavedContent(
                    { clear } as unknown as OfflineStore,
                    storageMock() as unknown as PlatformStorage,
                    logger() as unknown as AppLogger,
                )
                .subscribe();
            expect(clear).not.toHaveBeenCalled();
        });
    });

    describe('openRegistrationGate (FR-003)', () => {
        function setup(readyState: DocumentReadyState): {
            stable: Subject<boolean>;
            gate: { open: ReturnType<typeof vi.fn> };
            idle: { run: () => void };
            fireLoad: () => void;
        } {
            const stable = new Subject<boolean>();
            const target = new EventTarget();
            const document = { readyState, defaultView: target } as unknown as Document;
            const gate = { open: vi.fn() };
            const idle: { run: () => void } = { run: () => undefined };
            platformEffects
                .openRegistrationGate({ isStable: stable }, document, gate, task => {
                    idle.run = task;
                    return () => undefined;
                })
                .subscribe();
            return { stable, gate, idle, fireLoad: () => target.dispatchEvent(new Event('load')) };
        }

        it('FR-003: opens only once the first page is drawn with nothing in flight, the window has loaded, and the browser is idle', () => {
            const { stable, gate, idle, fireLoad } = setup('interactive');
            stable.next(false);
            stable.next(true);
            idle.run();
            expect(gate.open).not.toHaveBeenCalled();

            fireLoad();
            expect(gate.open).not.toHaveBeenCalled();
            idle.run();
            expect(gate.open).toHaveBeenCalledTimes(1);
        });

        it('FR-003: a window that has already loaded waits only for the app to settle and an idle moment', () => {
            const { stable, gate, idle } = setup('complete');
            stable.next(true);
            idle.run();
            expect(gate.open).toHaveBeenCalledTimes(1);
        });
    });
});
