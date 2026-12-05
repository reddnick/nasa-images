import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';

/** The latest an idle task waits for an idle period, in ms (`requestIdleCallback`'s `timeout`). */
export const IDLE_TIMEOUT_MS = 2_000;
/** Where the browser has no `requestIdleCallback` (Safari): a plain timer, in ms. */
export const IDLE_FALLBACK_MS = 1_000;

/**
 * Runs `task` once `view` is idle — `requestIdleCallback`, at the latest after
 * `IDLE_TIMEOUT_MS` — or after `IDLE_FALLBACK_MS` where the browser has no
 * idle callbacks. Returns a cancel. Without a window (no browser), never.
 */
export function scheduleWhenIdle(view: Window | null, task: () => void): () => void {
    if (!view) return () => undefined;
    if (typeof view.requestIdleCallback === 'function') {
        const id = view.requestIdleCallback(() => task(), { timeout: IDLE_TIMEOUT_MS });
        return () => view.cancelIdleCallback(id);
    }
    const id = view.setTimeout(task, IDLE_FALLBACK_MS);
    return () => view.clearTimeout(id);
}

/**
 * Work that may wait for the browser to have nothing better to do (a
 * prefetch): schedules on the document's window and returns a cancel.
 */
export const WHEN_IDLE = new InjectionToken<(task: () => void) => () => void>('WHEN_IDLE', {
    providedIn: 'root',
    factory: (): ((task: () => void) => () => void) => {
        const view = inject(DOCUMENT).defaultView;
        return task => scheduleWhenIdle(view, task);
    },
});
