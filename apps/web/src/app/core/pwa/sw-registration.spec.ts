import { TestBed } from '@angular/core/testing';
import { Observable } from 'rxjs';

import { swRegistrationOptions } from './sw-registration';
import { SwRegistrationGate } from './sw-registration-gate';

describe('swRegistrationOptions', () => {
    it('FR-001, FR-020: the worker is on only outside development, so ng serve and ng test run without one', () => {
        expect(TestBed.runInInjectionContext(swRegistrationOptions).enabled).toBe(false);
    });

    it('FR-003: the worker registers when the registration gate opens, not before', () => {
        const options = TestBed.runInInjectionContext(swRegistrationOptions);
        const strategy = options.registrationStrategy;
        if (typeof strategy !== 'function') throw new Error('expected a strategy function');
        const registered: unknown[] = [];
        const signal: Observable<unknown> = strategy();
        signal.subscribe(value => registered.push(value));
        expect(registered).toHaveLength(0);

        TestBed.inject(SwRegistrationGate).open();
        expect(registered).toHaveLength(1);
    });
});
