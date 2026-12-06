import { Routes } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { searchEffects } from './state/search.effects';
import { SEARCH_FEATURE_KEY, searchReducer } from './state/search.reducer';

const SEARCH_TITLE = 'NASA Image Search';

/**
 * Feature state lives on the route (ADR-0002) and outlives the page, which is what FR-021 needs. The query
 * history is not here: sync needs it on every page, so it is `HISTORY_PROVIDERS` (sync plan «Registration»).
 *
 * platform/prerender FR-003 (Q4): `/` and `/search` both draw the search page, with no redirect between
 * them — a redirect would be prebuilt as a refresh page, one more round trip. One parent carries the
 * state for both addresses: providing it on two sibling routes would run the effects twice.
 */
export const SEARCH_ROUTES: Routes = [
    {
        path: '',
        providers: [provideState(SEARCH_FEATURE_KEY, searchReducer), provideEffects(searchEffects)],
        children: [
            // Each import inline: the build maps an inline `import()` to its chunk and preloads it on the page.
            // The title is the one `index.html` carries; set on the route so it returns after a page that
            // has its own (the privacy policy, page not found — FR-028).
            {
                path: '',
                pathMatch: 'full',
                title: SEARCH_TITLE,
                loadComponent: () => import('./pages/search/search.page').then(m => m.SearchPage),
            },
            {
                path: 'search',
                title: SEARCH_TITLE,
                loadComponent: () => import('./pages/search/search.page').then(m => m.SearchPage),
            },
        ],
    },
];

/**
 * FR-028 (changed 2026-12-06): any address no other route matches — `/nope`, `/search/extra` — draws
 * "Page not found" at that address, with no redirect. Mounted last, as `**`, by `app.routes.ts`.
 */
export const NOT_FOUND_ROUTES: Routes = [
    {
        path: '',
        title: 'Page not found · NASA Image Search',
        loadComponent: () => import('./pages/not-found/not-found.page').then(m => m.NotFoundPage),
    },
];
