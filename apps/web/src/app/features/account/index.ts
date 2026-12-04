// The public entry of the account domain (root CLAUDE.md → Architecture rules).
// The app shell and other domains (sync, later) import from here and nowhere deeper.
import { EnvironmentProviders } from '@angular/core';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { accountEffects } from './state/account.effects';
import { accountFeature } from './state/account.reducer';

/**
 * The account state and effects, provided at the root (auth/accounts plan
 * «Web › State»): the header reads the session on every page from start-up,
 * and the effects check it on `ROOT_EFFECTS_INIT`. Pages stay lazy.
 */
export const ACCOUNT_PROVIDERS: EnvironmentProviders[] = [provideState(accountFeature), provideEffects(accountEffects)];

export { ACCOUNT_ROUTES, PRIVACY_ROUTES } from './account.routes';
export { AccountMenuComponent } from './components/account-menu/account-menu.component';
export type { Account } from './data/account.models';
export { accountActions } from './state/account.actions';
export type { DeletionWay, Session, SignedOutReason } from './state/account.reducer';
export type { AccountHeader } from './state/account.selectors';
export { selectAccount, selectAccountHeader, selectIsSignedIn, selectSession } from './state/account.selectors';
