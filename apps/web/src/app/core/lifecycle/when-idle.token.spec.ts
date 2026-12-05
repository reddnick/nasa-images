import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { IDLE_FALLBACK_MS, IDLE_TIMEOUT_MS, scheduleWhenIdle, WHEN_IDLE } from './when-idle.token';

describe('scheduleWhenIdle', () => {
    it('runs the task in an idle period, at the latest after the timeout', () => {
        const requestIdleCallback = vi.fn((_callback: IdleRequestCallback, _options?: IdleRequestOptions) => 7);
        const task = vi.fn();
        scheduleWhenIdle({ requestIdleCallback, cancelIdleCallback: vi.fn() } as unknown as Window, task);
        expect(requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: IDLE_TIMEOUT_MS });
        expect(task).not.toHaveBeenCalled();
        requestIdleCallback.mock.calls[0]?.[0]({ didTimeout: false, timeRemaining: () => 10 });
        expect(task).toHaveBeenCalledTimes(1);
    });

    it('cancels the idle callback', () => {
        const cancelIdleCallback = vi.fn();
        const cancel = scheduleWhenIdle(
            { requestIdleCallback: () => 7, cancelIdleCallback } as unknown as Window,
            vi.fn(),
        );
        cancel();
        expect(cancelIdleCallback).toHaveBeenCalledWith(7);
    });

    it('falls back to a timer where the browser has no requestIdleCallback (Safari)', () => {
        vi.useFakeTimers();
        try {
            const task = vi.fn();
            const view = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
            scheduleWhenIdle(view as unknown as Window, task);
            vi.advanceTimersByTime(IDLE_FALLBACK_MS - 1);
            expect(task).not.toHaveBeenCalled();
            vi.advanceTimersByTime(1);
            expect(task).toHaveBeenCalledTimes(1);

            const cancelled = vi.fn();
            scheduleWhenIdle(view as unknown as Window, cancelled)();
            vi.advanceTimersByTime(IDLE_FALLBACK_MS);
            expect(cancelled).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it('without a window (no browser) the task never runs', () => {
        const task = vi.fn();
        scheduleWhenIdle(null, task)();
        expect(task).not.toHaveBeenCalled();
    });
});

describe('WHEN_IDLE', () => {
    it("schedules on the document's window", () => {
        const requestIdleCallback = vi.fn(() => 1);
        TestBed.configureTestingModule({
            providers: [{ provide: DOCUMENT, useValue: { defaultView: { requestIdleCallback } } }],
        });
        TestBed.inject(WHEN_IDLE)(() => undefined);
        expect(requestIdleCallback).toHaveBeenCalledTimes(1);
    });
});
