import { Routes } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { historyEffects } from './state/history.effects';
import { HISTORY_FEATURE_KEY, historyReducer } from './state/history.reducer';
import { searchEffects } from './state/search.effects';
import { SEARCH_FEATURE_KEY, searchReducer } from './state/search.reducer';

/** Feature state lives on the route (ADR-0002) and outlives the page, which is what FR-021 needs. */
export const SEARCH_ROUTES: Routes = [
    {
        path: '',
        providers: [
            provideState(SEARCH_FEATURE_KEY, searchReducer),
            provideState(HISTORY_FEATURE_KEY, historyReducer),
            provideEffects(searchEffects, historyEffects),
        ],
        loadComponent: () => import('./pages/search/search.page').then(m => m.SearchPage),
    },
];
