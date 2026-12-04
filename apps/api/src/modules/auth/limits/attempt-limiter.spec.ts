import { Logger } from '@nestjs/common';

import { FakeClock } from '../../../../test/support/fake-clock.js';

import { AttemptLimiter } from './attempt-limiter.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

describe('AttemptLimiter', () => {
    let clock: FakeClock;
    let limiter: AttemptLimiter;

    beforeEach(() => {
        clock = new FakeClock();
        limiter = new AttemptLimiter(clock);
    });

    function fail(email: string): void {
        const decision = limiter.beginPasswordCheck(email);
        if (!decision.allowed) throw new Error(`check refused, retry after ${decision.retryAfterMs} ms`);
        limiter.endPasswordCheck(email, false);
    }

    describe('per-email pause', () => {
        it('FR-011: lets the first check through', () => {
            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({ allowed: true });
        });

        it('FR-011: after each failure the next check waits twice as long — 1 s, 2 s, 4 s', () => {
            fail('ann@example.com');
            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({ allowed: false, retryAfterMs: SECOND });

            clock.advance(SECOND);
            fail('ann@example.com');
            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({
                allowed: false,
                retryAfterMs: 2 * SECOND,
            });

            clock.advance(2 * SECOND);
            fail('ann@example.com');
            clock.advance(3 * SECOND);
            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({ allowed: false, retryAfterMs: SECOND });
        });

        it('FR-011: never waits more than 60 s', () => {
            for (let i = 0; i < 12; i++) {
                fail('ann@example.com');
                clock.advance(60 * SECOND);
            }
            fail('ann@example.com');

            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({
                allowed: false,
                retryAfterMs: 60 * SECOND,
            });
        });

        it('FR-011: a success resets the pause', () => {
            fail('ann@example.com');
            clock.advance(SECOND);
            limiter.beginPasswordCheck('ann@example.com');
            limiter.endPasswordCheck('ann@example.com', true);

            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({ allowed: true });
        });

        it('FR-011: one hour without a failure resets the pause', () => {
            for (let i = 0; i < 8; i++) {
                fail('ann@example.com');
                clock.advance(60 * SECOND);
            }
            clock.advance(HOUR);
            fail('ann@example.com');

            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({ allowed: false, retryAfterMs: SECOND });
        });

        it('FR-011 (changed 2026-12-04): one email is checked once at a time — a second check is refused, try again in 1 s', () => {
            limiter.beginPasswordCheck('ann@example.com');

            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({ allowed: false, retryAfterMs: SECOND });
            expect(limiter.beginPasswordCheck('bob@example.com')).toEqual({ allowed: true });
        });

        it('a cancelled check counts nothing and frees the email', () => {
            fail('ann@example.com');
            clock.advance(SECOND);
            limiter.beginPasswordCheck('ann@example.com');
            limiter.cancelPasswordCheck('ann@example.com');
            clock.advance(SECOND);

            expect(limiter.beginPasswordCheck('ann@example.com')).toEqual({ allowed: true });
        });

        it('FR-019: limits an email whether or not it is registered — the limiter never knows', () => {
            fail('nobody@example.com');

            expect(limiter.beginPasswordCheck('nobody@example.com').allowed).toBe(false);
        });

        it('SC-006: no more than 70 checks of one email fit in an hour', () => {
            let checks = 0;
            for (let elapsed = 0; elapsed <= HOUR; elapsed += 100) {
                if (limiter.beginPasswordCheck('ann@example.com').allowed) {
                    checks++;
                    limiter.endPasswordCheck('ann@example.com', false);
                }
                clock.advance(100);
            }

            expect(checks).toBeLessThanOrEqual(70);
            expect(checks).toBeGreaterThan(60);
        });
    });

    describe('per-source failed sign-ins', () => {
        it('FR-011: allows 20 failed sign-ins a minute from one source and refuses the 21st', () => {
            for (let i = 0; i < 20; i++) {
                expect(limiter.checkSignInSource('10.0.0.1').allowed).toBe(true);
                limiter.recordFailedSignIn('10.0.0.1');
                clock.advance(SECOND);
            }

            expect(limiter.checkSignInSource('10.0.0.1')).toEqual({ allowed: false, retryAfterMs: 40 * SECOND });
            expect(limiter.checkSignInSource('10.0.0.2').allowed).toBe(true);
        });

        it('FR-011: allows again once the oldest failure leaves the minute', () => {
            for (let i = 0; i < 20; i++) limiter.recordFailedSignIn('10.0.0.1');
            clock.advance(MINUTE);

            expect(limiter.checkSignInSource('10.0.0.1').allowed).toBe(true);
        });
    });

    describe('per-source sign-ups', () => {
        it('FR-011: allows 5 sign-ups an hour from one source, successful or not, and refuses the 6th', () => {
            for (let i = 0; i < 5; i++) {
                expect(limiter.takeSignUp('10.0.0.1').allowed).toBe(true);
                clock.advance(MINUTE);
            }

            expect(limiter.takeSignUp('10.0.0.1')).toEqual({ allowed: false, retryAfterMs: 55 * MINUTE });
            expect(limiter.takeSignUp('10.0.0.2').allowed).toBe(true);
        });

        it('FR-011: allows again an hour after the oldest sign-up', () => {
            for (let i = 0; i < 5; i++) limiter.takeSignUp('10.0.0.1');
            clock.advance(HOUR);

            expect(limiter.takeSignUp('10.0.0.1').allowed).toBe(true);
        });
    });

    describe('erasure', () => {
        it('FR-024: the sweep erases every record before it is an hour past its last attempt', () => {
            fail('ann@example.com');
            limiter.recordFailedSignIn('10.0.0.1');
            limiter.takeSignUp('10.0.0.2');
            clock.advance(30 * MINUTE);
            limiter.sweep();
            expect(limiter.recordCount()).toBe(2); // the minute-long sign-in window is already empty

            clock.advance(29 * MINUTE + 50 * SECOND);
            limiter.sweep();

            expect(limiter.recordCount()).toBe(0);
        });

        it('FR-024: keeps a record whose last attempt is recent', () => {
            fail('ann@example.com');
            clock.advance(59 * MINUTE);
            fail('ann@example.com');
            clock.advance(MINUTE);
            limiter.sweep();

            expect(limiter.recordCount()).toBe(1);
        });

        it('review: a failing scheduled sweep is logged as the attempt limiter and the timer keeps running', () => {
            vi.useFakeTimers();
            const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
            const sweep = vi.spyOn(limiter, 'sweep').mockImplementation(() => {
                throw new RangeError('boom');
            });
            try {
                limiter.onModuleInit();

                expect(() => vi.advanceTimersByTime(20 * SECOND)).not.toThrow();

                expect(sweep).toHaveBeenCalledTimes(2);
                expect(logged).toHaveBeenCalledTimes(2);
                expect(logged.mock.calls[0]?.[0]).toBe('AttemptLimiter sweep failed: RangeError');
            } finally {
                limiter.onModuleDestroy();
                vi.useRealTimers();
                vi.restoreAllMocks();
            }
        });

        it('does not erase a check that is still running', () => {
            limiter.beginPasswordCheck('ann@example.com');
            clock.advance(2 * HOUR);
            limiter.sweep();

            expect(limiter.recordCount()).toBe(1);
        });
    });
});
