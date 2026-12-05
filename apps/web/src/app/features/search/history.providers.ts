import { EnvironmentProviders } from '@angular/core';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { historyEffects } from './state/history.effects';
import { HISTORY_FEATURE_KEY, historyReducer } from './state/history.reducer';

/**
 * The query history's state and effects (ADR-0002), provided on the lazy route around every page (sync plan
 * «Registration»): sync keeps the history in step and removes it at sign-out, which may happen on
 * `/account`. Lazy, so nothing of it reaches the initial bundle; the effects start before any page renders,
 * so the history is restored before the first keystroke (FR-021).
 */
export const HISTORY_PROVIDERS: EnvironmentProviders[] = [
    provideState(HISTORY_FEATURE_KEY, historyReducer),
    provideEffects(historyEffects),
];
