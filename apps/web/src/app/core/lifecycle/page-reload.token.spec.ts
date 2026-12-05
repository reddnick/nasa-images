import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { PAGE_RELOAD } from './page-reload.token';

describe('PAGE_RELOAD', () => {
    it('sync FR-026: reloads the page of the window', () => {
        const reload = vi.fn();
        TestBed.configureTestingModule({
            providers: [{ provide: DOCUMENT, useValue: { defaultView: { location: { reload } } } }],
        });
        TestBed.inject(PAGE_RELOAD)();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it('without a window it does nothing and does not throw', () => {
        TestBed.configureTestingModule({ providers: [{ provide: DOCUMENT, useValue: { defaultView: null } }] });
        expect(() => TestBed.inject(PAGE_RELOAD)()).not.toThrow();
    });
});
