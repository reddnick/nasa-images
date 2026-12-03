import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { PAGE_LEAVE } from './page-leave.token';

describe('PAGE_LEAVE', () => {
    function setVisibility(state: DocumentVisibilityState): void {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    }

    afterEach(() => setVisibility('visible'));

    it('FR-021 (QA re-test BUG-1): emits when the page is hidden for a reload, a navigation or a tab close', () => {
        const left = vi.fn();
        const subscription = TestBed.inject(PAGE_LEAVE).subscribe(left);
        window.dispatchEvent(new Event('pagehide'));
        expect(left).toHaveBeenCalledTimes(1);
        subscription.unsubscribe();
    });

    it('FR-021 (QA re-test BUG-1): emits when the tab goes to the background (mobile may never send pagehide), not when it comes back', () => {
        const left = vi.fn();
        const subscription = TestBed.inject(PAGE_LEAVE).subscribe(left);
        setVisibility('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        setVisibility('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(left).toHaveBeenCalledTimes(1);
        subscription.unsubscribe();
    });

    it('FR-022: without a window (no browser) it never emits and never throws', () => {
        TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }] });
        const left = vi.fn();
        expect(() => TestBed.inject(PAGE_LEAVE).subscribe(left).unsubscribe()).not.toThrow();
        expect(left).not.toHaveBeenCalled();
    });
});
