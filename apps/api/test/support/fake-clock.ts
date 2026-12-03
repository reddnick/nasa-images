import { Clock } from '../../src/common/clock/clock.js';

/** A clock that only moves when a test moves it. */
export class FakeClock extends Clock {
    private current: number;

    constructor(start: Date = new Date('2026-12-03T10:00:00.000Z')) {
        super();
        this.current = start.getTime();
    }

    now(): Date {
        return new Date(this.current);
    }

    advance(ms: number): void {
        this.current += ms;
    }
}
