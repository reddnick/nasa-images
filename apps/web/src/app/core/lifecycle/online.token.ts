import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';
import { defer, distinctUntilChanged, fromEvent, map, merge, Observable, of, startWith } from 'rxjs';

/**
 * Whether the browser believes it has a network: what it knows at
 * subscription, then every change (`online` / `offline` on the window), once
 * per change. Sync shows "waiting — offline" from it and retries at once when
 * the connection returns (FR-009, FR-015, FR-020). `navigator.onLine` can be
 * `true` without a working route to the server; a failed request still
 * decides that. No window (no browser): online, once.
 */
export const NETWORK_ONLINE = new InjectionToken<Observable<boolean>>('NETWORK_ONLINE', {
    providedIn: 'root',
    factory: (): Observable<boolean> => {
        const view = inject(DOCUMENT).defaultView;
        if (!view) return of(true);
        return defer(() =>
            merge(
                fromEvent(view, 'online').pipe(map(() => true)),
                fromEvent(view, 'offline').pipe(map(() => false)),
            ).pipe(startWith(view.navigator.onLine), distinctUntilChanged()),
        );
    },
});
