import { Routes } from '@angular/router';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { historyDialogEffects } from './state/history.effects';
import { searchEffects } from './state/search.effects';
import { SEARCH_FEATURE_KEY, searchReducer } from './state/search.reducer';

/** Feature state lives on the route (ADR-0002) and outlives the page, which is what FR-021 needs. */
export const SEARCH_ROUTES: Routes = [
    {
        path: '',
        providers: [
            provideState(SEARCH_FEATURE_KEY, searchReducer),
            provideEffects(searchEffects, historyDialogEffects),
        ],
        loadComponent: () => import('./pages/search/search.page').then(m => m.SearchPage),
    },
];
