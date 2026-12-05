import { TestBed } from '@angular/core/testing';
import { provideStore } from '@ngrx/store';
import { INITIAL_OPTIONS } from '@ngrx/store-devtools';

import { redactSecrets } from './devtools-sanitizer';
import { provideDevtools } from './devtools.providers';

describe('provideDevtools', () => {
    it('wires the Redux devtools in a dev build, with every password redacted (auth/accounts FR-018)', () => {
        TestBed.configureTestingModule({ providers: [provideStore(), provideDevtools()] });
        const options = TestBed.inject(INITIAL_OPTIONS);
        expect(options.actionSanitizer).toBe(redactSecrets);
        expect(options.maxAge).toBe(50);
    });

    it('provides nothing in a production build, so the devtools code is left out of the bundle', () => {
        vi.stubGlobal('ngDevMode', false);
        try {
            expect(provideDevtools()).toEqual([]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
