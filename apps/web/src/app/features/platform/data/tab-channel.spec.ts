import { DOCUMENT } from '@angular/common';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { APP_VERSION, AppBuild } from '../../../core/config/app-version.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage } from '../../../core/storage/browser-storage';

import { NEWEST_BUILD_KEY, TabChannel } from './tab-channel';

/** Delivers each message to every other channel of the same name, like the browser does. */
class FakeChannel extends EventTarget {
    static readonly open: FakeChannel[] = [];
    constructor(readonly name: string) {
        super();
        FakeChannel.open.push(this);
    }
    postMessage(data: unknown): void {
        for (const other of FakeChannel.open) {
            if (other !== this && other.name === this.name) other.dispatchEvent(new MessageEvent('message', { data }));
        }
    }
    close(): void {
        FakeChannel.open.splice(FakeChannel.open.indexOf(this), 1);
    }
}

const OLD: AppBuild = { id: 'a1', builtAt: '2026-12-01T10:00:00Z' };
const NEW: AppBuild = { id: 'b2', builtAt: '2026-12-06T10:00:00Z' };

describe('TabChannel', () => {
    afterEach(() => {
        FakeChannel.open.length = 0;
        localStorage.clear();
    });

    /** Each tab is its own injector, as each browser tab is its own app. */
    function tab(
        build: AppBuild,
        view: object = {
            localStorage,
            BroadcastChannel: FakeChannel,
            addEventListener: (): void => undefined,
            removeEventListener: (): void => undefined,
        },
    ): TabChannel {
        const injector = createEnvironmentInjector(
            [
                TabChannel,
                BrowserStorage,
                { provide: DOCUMENT, useValue: { defaultView: view } },
                { provide: APP_VERSION, useValue: build },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
            TestBed.inject(EnvironmentInjector),
        );
        return injector.get(TabChannel);
    }

    it('FR-016: a tab hears of a newer build another tab announces; an older or equal one is ignored', () => {
        const old = tab(OLD);
        const heard: AppBuild[] = [];
        old.newerBuild$.subscribe(build => heard.push(build));

        tab(NEW).announce();
        tab(OLD).announce();

        expect(heard).toEqual([NEW]);
    });

    it('FR-016: a newer build announced before this tab started is found in the profile at start', () => {
        tab(NEW).announce();
        expect(localStorage.getItem(NEWEST_BUILD_KEY)).toBe(JSON.stringify(NEW));

        const heard: AppBuild[] = [];
        tab(OLD).newerBuild$.subscribe(build => heard.push(build));
        expect(heard).toEqual([NEW]);
    });

    it('FR-016: an older build never overwrites the newest one recorded', () => {
        tab(NEW).announce();
        tab(OLD).announce();
        expect(localStorage.getItem(NEWEST_BUILD_KEY)).toBe(JSON.stringify(NEW));
    });

    it('QA 2026-12-06 BUG 3: a tab whose newer build cannot be reached records its own build as the newest', () => {
        tab(NEW).announce();
        tab(OLD).recordAsNewest();
        expect(localStorage.getItem(NEWEST_BUILD_KEY)).toBe(JSON.stringify(OLD));
        const heard: AppBuild[] = [];
        tab(OLD).newerBuild$.subscribe(build => heard.push(build));
        expect(heard).toEqual([]);
    });

    it('FR-014, FR-016: Reload in one tab asks every other tab to switch', () => {
        const other = tab(OLD);
        let requests = 0;
        other.switchRequested$.subscribe(() => requests++);

        tab(OLD).requestSwitch();

        expect(requests).toBe(1);
    });

    it('a message of another shape is ignored', () => {
        const other = tab(OLD);
        const heard: unknown[] = [];
        other.newerBuild$.subscribe(build => heard.push(build));
        other.switchRequested$.subscribe(() => heard.push('switch'));
        new FakeChannel('nasa-search.app').postMessage({ kind: 'build', build: { id: 3 } });
        new FakeChannel('nasa-search.app').postMessage('hello');
        expect(heard).toEqual([]);
    });

    it('FR-016: without BroadcastChannel a newer build still arrives through the profile storage', () => {
        const view = {
            localStorage,
            addEventListener: window.addEventListener.bind(window),
            removeEventListener: window.removeEventListener.bind(window),
        };
        const old = tab(OLD, view);
        const heard: AppBuild[] = [];
        old.newerBuild$.subscribe(build => heard.push(build));

        localStorage.setItem(NEWEST_BUILD_KEY, JSON.stringify(NEW));
        window.dispatchEvent(
            new StorageEvent('storage', {
                key: NEWEST_BUILD_KEY,
                newValue: JSON.stringify(NEW),
                storageArea: localStorage,
            }),
        );

        expect(heard).toEqual([NEW]);
    });
});
