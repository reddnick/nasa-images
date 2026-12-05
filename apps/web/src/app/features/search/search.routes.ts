import { Type } from '@angular/core';
import { Routes } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { searchEffects } from './state/search.effects';
import { SEARCH_FEATURE_KEY, searchReducer } from './state/search.reducer';

/**
 * Feature state lives on the route (ADR-0002) and outlives the page, which is what FR-021 needs. The query
 * history is not here: sync needs it on every page, so it is `HISTORY_PROVIDERS` (sync plan «Registration»).
 *
 * platform/prerender FR-003 (Q4): `/` and `/search` both draw the search page, with no redirect between
 * them — a redirect would be prebuilt as a refresh page, one more round trip. One parent carries the
 * state for both addresses: providing it on two sibling routes would run the effects twice.
 */
const searchPage = (): Promise<Type<unknown>> => import('./pages/search/search.page').then(m => m.SearchPage);

export const SEARCH_ROUTES: Routes = [
    {
        path: '',
        providers: [provideState(SEARCH_FEATURE_KEY, searchReducer), provideEffects(searchEffects)],
        children: [
            { path: '', pathMatch: 'full', loadComponent: searchPage },
            { path: 'search', loadComponent: searchPage },
        ],
    },
];
