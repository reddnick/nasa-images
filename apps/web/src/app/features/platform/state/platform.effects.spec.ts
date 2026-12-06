import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { NEVER, of, Subject } from 'rxjs';
import { TestScheduler } from 'rxjs/testing';

import { AppBuild } from '../../../core/config/app-version.token';
import { OfflineStore } from '../../../core/offline/offline-store';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { accountActions } from '../../account';
import { AppUpdates } from '../data/app-updates';
import { PlatformStorage } from '../data/platform-storage';
import { TabChannel } from '../data/tab-channel';

import { platformActions } from './platform.actions';
import { platformEffects, UPDATE_CHECK_INTERVAL_MS } from './platform.effects';
import { selectIsOnline, selectUpdateBlocked, selectUpdateState } from './platform.selectors';

const NEW: AppBuild = { id: 'b2', builtAt: '2026-12-06T10:00:00Z' };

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
            expectObservable(platformEffects.followOtherTabs(channel, updates)).toBe('-ou', {
                o: platformActions.switchRequested({ reason: 'other-tab' }),
                u: platformActions.switchRequested({ reason: 'unrecoverable' }),
            });
            scheduler.flush();
            expect(requestSwitch).toHaveBeenCalledTimes(1);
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
            expectObservable(platformEffects.freezeOnNewerBuild(channel, { freeze } as unknown as BrowserStorage)).toBe(
                '-s',
                { s: platformActions.switchRequested({ reason: 'other-tab' }) },
            );
            scheduler.flush();
            expect(freeze).toHaveBeenCalledTimes(1);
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

    it('FR-025: every sign-out, online or offline, and the account\u2019s removal clear the saved results and images', () => {
        scheduler.run(({ hot, expectObservable }) => {
            const clear = vi.fn(() => Promise.resolve(true));
            const actions$ = hot('abcd', {
                a: accountActions.signedOut(),
                b: accountActions.accountDeleted({ way: 'password' }),
                c: accountActions.sessionLost({ reason: 'account-deleted' }),
                d: accountActions.sessionLost({ reason: 'session-expired' }),
            });
            expectObservable(platformEffects.clearSavedContent(actions$, { clear } as unknown as OfflineStore)).toBe(
                '',
            );
            scheduler.flush();
            expect(clear).toHaveBeenCalledTimes(3);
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
