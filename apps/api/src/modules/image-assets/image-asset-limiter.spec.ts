import { Logger } from '@nestjs/common';

import { FakeClock } from '../../../test/support/fake-clock.js';

import { ImageAssetLimiter } from './image-asset-limiter.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe('ImageAssetLimiter', () => {
    let clock: FakeClock;
    let limiter: ImageAssetLimiter;

    beforeEach(() => {
        clock = new FakeClock();
        limiter = new ImageAssetLimiter(clock, 3);
    });

    it('FR-011: lets an IP save its limit of images in a minute and refuses the next, saying when to come back', () => {
        for (let i = 0; i < 3; i++) {
            expect(limiter.take('10.0.0.1')).toEqual({ allowed: true });
            clock.advance(10 * SECOND);
        }
        expect(limiter.take('10.0.0.1')).toEqual({ allowed: false, retryAfterMs: 30 * SECOND });
    });

    it('FR-011: a refused save does not count, and the window slides: once the oldest save is a minute old, one more fits', () => {
        for (let i = 0; i < 3; i++) limiter.take('10.0.0.1');
        expect(limiter.take('10.0.0.1').allowed).toBe(false);
        clock.advance(MINUTE);
        expect(limiter.take('10.0.0.1')).toEqual({ allowed: true });
    });

    it('FR-011: every IP has its own limit', () => {
        for (let i = 0; i < 3; i++) limiter.take('10.0.0.1');
        expect(limiter.take('10.0.0.2')).toEqual({ allowed: true });
    });

    it('the sweep forgets IPs that saved nothing for a minute, so memory follows the active sources', () => {
        limiter.take('10.0.0.1');
        clock.advance(30 * SECOND);
        limiter.take('10.0.0.2');
        clock.advance(30 * SECOND);
        limiter.sweep();
        expect(limiter.sourceCount()).toBe(1);
        clock.advance(30 * SECOND);
        limiter.sweep();
        expect(limiter.sourceCount()).toBe(0);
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
