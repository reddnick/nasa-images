import { DOCUMENT } from '@angular/common';
import { createEnvironmentInjector, EnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { APP_VERSION, AppBuild } from '../../../core/config/app-version.token';
import { AppLogger } from '../../../core/logging/app-logger';

import { SWITCHED_FROM_KEY, SwitchGuard } from './switch-guard';

const A: AppBuild = { id: 'a1', builtAt: '2026-12-01T10:00:00Z' };
const B: AppBuild = { id: 'b2', builtAt: '2026-12-06T10:00:00Z' };

describe('SwitchGuard', () => {
    afterEach(() => sessionStorage.clear());

    /** One load of the page: its own injector, as a reload starts the app anew in the same tab. */
    function load(build: AppBuild, view: object = { sessionStorage }): SwitchGuard {
        const injector = createEnvironmentInjector(
            [
                SwitchGuard,
                { provide: DOCUMENT, useValue: { defaultView: view } },
                { provide: APP_VERSION, useValue: build },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
            TestBed.inject(EnvironmentInjector),
        );
        return injector.get(SwitchGuard);
    }

    it('QA 2026-12-06 BUG 3: a switch this tab made on its own, which brought it back to the same build, is not made again', () => {
        const first = load(A);
        expect(first.hasLeftFor('b2')).toBe(false);
        first.leaving('b2');
        // The same load hears the same build again before it reloads: still its first switch.
        expect(first.hasLeftFor('b2')).toBe(false);

        const again = load(A);
        expect(again.hasLeftFor('b2')).toBe(true);
        expect(again.hasLeftFor('c3')).toBe(false);
        expect(again.hasLeftFor('switch')).toBe(false);
    });

    it('QA 2026-12-06 BUG 3: a switch that reached another build leaves nothing in the way of the next one', () => {
        load(A).leaving('b2');
        const arrived = load(B);
        expect(arrived.hasLeftFor('b2')).toBe(false);
        arrived.leaving('c3');
        expect(load(B).hasLeftFor('c3')).toBe(true);
        expect(JSON.parse(sessionStorage.getItem(SWITCHED_FROM_KEY) ?? '[]')).toHaveLength(2);
    });

    it('QA 2026-12-06 BUG 3: without session storage it never throws, and guards nothing across loads', () => {
        const refusing = {
            get sessionStorage(): Storage {
                throw new DOMException('denied', 'SecurityError');
            },
        };
        const first = load(A, refusing);
        expect(() => first.leaving('b2')).not.toThrow();
        expect(load(A, refusing).hasLeftFor('b2')).toBe(false);
        expect(load(A, {}).hasLeftFor('b2')).toBe(false);
    });

    it('QA 2026-12-06 BUG 3: a record of another shape counts as none', () => {
        sessionStorage.setItem(SWITCHED_FROM_KEY, '{"from":"a1"}');
        expect(load(A).hasLeftFor('b2')).toBe(false);
        sessionStorage.setItem(SWITCHED_FROM_KEY, 'not json');
        expect(load(A).hasLeftFor('b2')).toBe(false);
    });
});
