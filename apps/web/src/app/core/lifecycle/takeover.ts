import { DOCUMENT } from '@angular/common';
import { afterNextRender, EnvironmentProviders, inject, Injector, provideEnvironmentInitializer } from '@angular/core';
import { NavigationEnd, NavigationError, Router } from '@angular/router';
import { first } from 'rxjs';

/** Set on `<html>` once the app has drawn its first page — the moment it is usable. */
export const APP_READY_ATTRIBUTE = 'data-app-ready';

/**
 * Whether the page being drawn is the app's first: on a prebuilt page, the one the app takes over, where
 * the user may already have typed or moved focus (platform/prerender FR-010, FR-011). Later pages are
 * drawn by a navigation inside the app, as before prerender.
 */
export function isFirstPage(document: Document): boolean {
    return !document.documentElement.hasAttribute(APP_READY_ATTRIBUTE);
}

/**
 * platform/prerender: marks `<html data-app-ready>` once the router's first navigation has ended and its
 * page is drawn — the moment the app has taken over the page (or, without a prebuilt page, drawn it).
 * The start-up script in `index.html` hides the load-failure message on it (FR-013) and the first-page
 * probe measures "usable" by it (FR-012, SC-002). A first navigation that fails never sets it, so the
 * message shows after 10 s. Browser only: `afterNextRender` never runs while a page is built.
 */
export function provideTakeoverMark(): EnvironmentProviders {
    return provideEnvironmentInitializer(() => {
        const document = inject(DOCUMENT);
        const injector = inject(Injector);
        inject(Router)
            .events.pipe(first(event => event instanceof NavigationEnd || event instanceof NavigationError))
            .subscribe(event => {
                if (!(event instanceof NavigationEnd)) return;
                afterNextRender(() => document.documentElement.setAttribute(APP_READY_ATTRIBUTE, ''), {
                    injector,
                });
            });
    });
}
