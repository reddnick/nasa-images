import { isFilledString, isIsoDateTime, isRecord } from './checked';

describe('hand checks of the initial bundle (sync T462)', () => {
    it('an ISO date-time is UTC, as the API writes it; anything else is not', () => {
        for (const value of ['2026-12-04T08:30:00.000Z', '2026-12-04T08:30:00Z', '2026-12-04T08:30Z']) {
            expect(isIsoDateTime(value)).toBe(true);
        }
        for (const value of ['yesterday', '2026-12-04', '2026-12-04T08:30:00+02:00', '2026-13-40T08:30:00Z', 42]) {
            expect(isIsoDateTime(value)).toBe(false);
        }
    });

    it('a record is a plain object, not null or an array; a filled string has a character', () => {
        expect([isRecord({}), isRecord(null), isRecord([]), isRecord('x')]).toEqual([true, false, false, false]);
        expect([isFilledString('a'), isFilledString(''), isFilledString(1)]).toEqual([true, false, false]);
    });
});
