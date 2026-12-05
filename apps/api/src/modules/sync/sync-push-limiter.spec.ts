import { Logger } from '@nestjs/common';

import { FakeClock } from '../../../test/support/fake-clock.js';

import { SyncPushLimiter } from './sync-push-limiter.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe('SyncPushLimiter', () => {
    let clock: FakeClock;
    let limiter: SyncPushLimiter;

    beforeEach(() => {
        clock = new FakeClock();
        limiter = new SyncPushLimiter(clock, 3);
    });

    it('lets an account push its limit within a minute and refuses the next, saying when to come back', () => {
        for (let i = 0; i < 3; i++) {
            expect(limiter.take('ann')).toEqual({ allowed: true });
            clock.advance(10 * SECOND);
        }
        expect(limiter.take('ann')).toEqual({ allowed: false, retryAfterMs: 30 * SECOND });
    });

    it('a refused push does not count, and the window slides: once the oldest push is a minute old, one more fits', () => {
        for (let i = 0; i < 3; i++) limiter.take('ann');
        expect(limiter.take('ann').allowed).toBe(false);
        clock.advance(MINUTE);
        expect(limiter.take('ann')).toEqual({ allowed: true });
    });

    it('FR-004: every account has its own limit', () => {
        for (let i = 0; i < 3; i++) limiter.take('ann');
        expect(limiter.take('bob')).toEqual({ allowed: true });
    });

    it('the sweep forgets accounts that pushed nothing for a minute, so memory follows the active accounts', () => {
        limiter.take('ann');
        clock.advance(30 * SECOND);
        limiter.take('bob');
        clock.advance(30 * SECOND);
        limiter.sweep();
        expect(limiter.accountCount()).toBe(1);
        clock.advance(30 * SECOND);
        limiter.sweep();
        expect(limiter.accountCount()).toBe(0);
    });

    it('a failing scheduled sweep is logged with its message and the timer keeps running', () => {
        vi.useFakeTimers();
        const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        vi.spyOn(limiter, 'sweep').mockImplementation(() => {
            throw new RangeError('boom');
        });
        limiter.onModuleInit();
        vi.advanceTimersByTime(2 * MINUTE);
        expect(logged).toHaveBeenCalledTimes(2);
        expect(logged.mock.calls[0]?.[0]).toContain('boom');
        limiter.onModuleDestroy();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });
});
