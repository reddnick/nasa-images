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

/**
 * The same belief as `NETWORK_ONLINE`, read at the moment of the call, for
 * checks that need the value now rather than a stream: the retry interceptor
 * never retries offline (FR-012, FR-009), search reads saved results only
 * offline (FR-010). No window (no browser): online.
 */
export const NETWORK_ONLINE_NOW = new InjectionToken<() => boolean>('NETWORK_ONLINE_NOW', {
    providedIn: 'root',
    factory: (): (() => boolean) => {
        const view = inject(DOCUMENT).defaultView;
        return (): boolean => view?.navigator.onLine ?? true;
    },
});
