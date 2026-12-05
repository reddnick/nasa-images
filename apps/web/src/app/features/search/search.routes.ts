import { Routes } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { searchEffects } from './state/search.effects';
import { SEARCH_FEATURE_KEY, searchReducer } from './state/search.reducer';

/**
 * Feature state lives on the route (ADR-0002) and outlives the page, which is what FR-021 needs. The query
 * history is not here: sync needs it on every page, so it is `HISTORY_PROVIDERS` (sync plan «Registration»).
 */
export const SEARCH_ROUTES: Routes = [
    {
        path: '',
        providers: [provideState(SEARCH_FEATURE_KEY, searchReducer), provideEffects(searchEffects)],
        loadComponent: () => import('./pages/search/search.page').then(m => m.SearchPage),
    },
];
