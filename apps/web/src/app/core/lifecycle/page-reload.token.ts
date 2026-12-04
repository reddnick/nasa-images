import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';

/**
 * Reloads the page — what sync asks the user to do when the account speaks
 * a newer version or holds data this one cannot read (sync FR-026). A token,
 * so no component touches `location` and tests can watch the call. No
 * window (no browser): does nothing.
 */
export const PAGE_RELOAD = new InjectionToken<() => void>('PAGE_RELOAD', {
    providedIn: 'root',
    factory: (): (() => void) => {
        const view = inject(DOCUMENT).defaultView;
        return () => view?.location.reload();
    },
});
