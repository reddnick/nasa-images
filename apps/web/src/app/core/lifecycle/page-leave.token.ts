import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';
import { filter, fromEvent, map, merge, NEVER, Observable } from 'rxjs';

/**
 * Emits when the page is about to go away or may never come back: a reload,
 * a navigation, a tab close (`pagehide`), or the tab moving to the
 * background (`visibilitychange` → hidden — on mobile the last event a page
 * is guaranteed to see). Debounced writes listen to it and flush at once,
 * so a change made a moment before leaving is not lost (query history
 * FR-021, QA re-test 2026-12-03). Both events fire synchronously, so a
 * `localStorage` write inside the handler lands before the page unloads.
 * No window (no browser): never emits.
 */
export const PAGE_LEAVE = new InjectionToken<Observable<void>>('PAGE_LEAVE', {
    providedIn: 'root',
    factory: (): Observable<void> => {
        const document = inject(DOCUMENT);
        const view = document.defaultView;
        if (!view) return NEVER;
        return merge(
            fromEvent(view, 'pagehide'),
            fromEvent(document, 'visibilitychange').pipe(filter(() => document.visibilityState === 'hidden')),
        ).pipe(map((): void => undefined));
    },
});
