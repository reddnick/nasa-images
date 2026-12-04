import { FakeClock } from '../../../test/support/fake-clock.js';

import { RequestThrottle } from './request-throttle.js';

const SECOND = 1000;

describe('RequestThrottle', () => {
    let clock: FakeClock;
    let throttle: RequestThrottle;

    beforeEach(() => {
        clock = new FakeClock();
        throttle = new RequestThrottle(3, clock);
    });

    it('FR-011 (changed 2026-12-04): lets a source make the configured number of requests a minute, refuses the next', () => {
        for (let i = 0; i < 3; i++) expect(throttle.take('10.0.0.1')).toEqual({ allowed: true });

        expect(throttle.take('10.0.0.1')).toEqual({ allowed: false, retryAfterMs: 60 * SECOND });
        expect(throttle.take('10.0.0.2')).toEqual({ allowed: true });
    });

    it('says how long until the minute is over, and allows again then', () => {
        for (let i = 0; i < 3; i++) throttle.take('10.0.0.1');
        clock.advance(45 * SECOND);

        expect(throttle.take('10.0.0.1')).toEqual({ allowed: false, retryAfterMs: 15 * SECOND });
        clock.advance(15 * SECOND);
        expect(throttle.take('10.0.0.1')).toEqual({ allowed: true });
    });

    it('FR-024 (changed 2026-12-04): holds a source only for its current minute', () => {
        throttle.take('10.0.0.1');
        throttle.take('10.0.0.2');
        expect(throttle.size).toBe(2);

        clock.advance(61 * SECOND);
        throttle.take('10.0.0.3');

        expect(throttle.size).toBe(1);
    });
});
