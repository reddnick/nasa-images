import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';

/**
 * Whether the page is the one the user sees right now (`visibilityState`):
 * a notice meant for the user is said by the tab in front, never by one in
 * the background (sync FR-027 with FR-019). No window (no browser): never.
 */
export const PAGE_VISIBLE = new InjectionToken<() => boolean>('PAGE_VISIBLE', {
    providedIn: 'root',
    factory: (): (() => boolean) => {
        const document = inject(DOCUMENT);
        if (!document.defaultView) return () => false;
        return () => document.visibilityState === 'visible';
    },
});
