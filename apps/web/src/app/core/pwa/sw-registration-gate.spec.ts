import { TestBed } from '@angular/core/testing';

import { SwRegistrationGate } from './sw-registration-gate';

describe('SwRegistrationGate', () => {
    it('FR-003: stays shut until opened, then lets the worker register once — late listeners too', () => {
        const gate = TestBed.inject(SwRegistrationGate);
        const early: number[] = [];
        gate.opened$.subscribe(() => early.push(1));
        expect(early).toEqual([]);

        gate.open();
        gate.open();

        const late: number[] = [];
        gate.opened$.subscribe(() => late.push(1));
        expect(early).toEqual([1]);
        expect(late).toEqual([1]);
    });
});
