import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { NETWORK_ONLINE } from './online.token';

describe('NETWORK_ONLINE', () => {
    function setOnline(online: boolean): void {
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
    }

    afterEach(() => setOnline(true));

    it('FR-015, FR-020: starts with what the browser knows now', () => {
        setOnline(false);
        const seen: boolean[] = [];
        TestBed.inject(NETWORK_ONLINE)
            .subscribe(online => seen.push(online))
            .unsubscribe();
        expect(seen).toEqual([false]);
    });

    it('FR-009, FR-015: follows the offline and online events, once per change', () => {
        const seen: boolean[] = [];
        const subscription = TestBed.inject(NETWORK_ONLINE).subscribe(online => seen.push(online));

        setOnline(false);
        window.dispatchEvent(new Event('offline'));
        window.dispatchEvent(new Event('offline'));
        setOnline(true);
        window.dispatchEvent(new Event('online'));

        expect(seen).toEqual([true, false, true]);
        subscription.unsubscribe();
    });

    it('without a window (no browser) it reports online once and never throws', () => {
        TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }] });
        const seen: boolean[] = [];
        expect(() =>
            TestBed.inject(NETWORK_ONLINE)
                .subscribe(online => seen.push(online))
                .unsubscribe(),
        ).not.toThrow();
        expect(seen).toEqual([true]);
    });
});
