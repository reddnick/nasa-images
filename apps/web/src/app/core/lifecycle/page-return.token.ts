import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';
import { filter, fromEvent, map, NEVER, Observable } from 'rxjs';

/**
 * Emits when the tab comes back to the foreground (`visibilitychange` →
 * visible) — one of the moments a signed-in device fetches what other
 * devices changed (sync FR-009, SC-001). Opening the app is a moment of its
 * own, so nothing is emitted on subscription. No window (no browser): never
 * emits.
 */
export const PAGE_RETURN = new InjectionToken<Observable<void>>('PAGE_RETURN', {
    providedIn: 'root',
    factory: (): Observable<void> => {
        const document = inject(DOCUMENT);
        if (!document.defaultView) return NEVER;
        return fromEvent(document, 'visibilitychange').pipe(
            filter(() => document.visibilityState === 'visible'),
            map((): void => undefined),
        );
    },
});
