import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { PAGE_VISIBLE } from './page-visible.token';

describe('PAGE_VISIBLE', () => {
    function setVisibility(state: DocumentVisibilityState): void {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    }

    afterEach(() => setVisibility('visible'));

    it('sync FR-027: says whether the page is the one in front, at the moment it is asked', () => {
        const isVisible = TestBed.inject(PAGE_VISIBLE);
        expect(isVisible()).toBe(true);
        setVisibility('hidden');
        expect(isVisible()).toBe(false);
    });

    it('without a window nothing is in front', () => {
        TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }] });
        expect(TestBed.inject(PAGE_VISIBLE)()).toBe(false);
    });
});
