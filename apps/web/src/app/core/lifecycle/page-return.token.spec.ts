import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { PAGE_RETURN } from './page-return.token';

describe('PAGE_RETURN', () => {
    function setVisibility(state: DocumentVisibilityState): void {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    }

    afterEach(() => setVisibility('visible'));

    it('FR-009: emits when the tab comes back to the foreground, not when it leaves', () => {
        const returned = vi.fn();
        const subscription = TestBed.inject(PAGE_RETURN).subscribe(returned);

        setVisibility('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(returned).not.toHaveBeenCalled();

        setVisibility('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(returned).toHaveBeenCalledTimes(1);
        subscription.unsubscribe();
    });

    it('FR-009: does not emit on subscription — opening the app is its own moment', () => {
        const returned = vi.fn();
        TestBed.inject(PAGE_RETURN).subscribe(returned).unsubscribe();
        expect(returned).not.toHaveBeenCalled();
    });

    it('without a window (no browser) it never emits and never throws', () => {
        TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }] });
        const returned = vi.fn();
        expect(() => TestBed.inject(PAGE_RETURN).subscribe(returned).unsubscribe()).not.toThrow();
        expect(returned).not.toHaveBeenCalled();
    });
});
