import { Routes } from '@angular/router';

import { signedInGuard } from './guards/signed-in.guard';
import { signedOutGuard } from './guards/signed-out.guard';

/** `/account/*` (plan «Web › Domain and routes»): only lazy pages, guards and titles. */
export const ACCOUNT_ROUTES: Routes = [
    {
        path: '',
        pathMatch: 'full',
        title: 'Your account · NASA Image Search',
        canActivate: [signedInGuard],
        loadComponent: () => import('./pages/account/account.page').then(m => m.AccountPage),
    },
    {
        path: 'sign-in',
        title: 'Sign in · NASA Image Search',
        canActivate: [signedOutGuard],
        loadComponent: () => import('./pages/sign-in/sign-in.page').then(m => m.SignInPage),
    },
    {
        path: 'sign-up',
        title: 'Create an account · NASA Image Search',
        canActivate: [signedOutGuard],
        loadComponent: () => import('./pages/sign-up/sign-up.page').then(m => m.SignUpPage),
    },
];

/** `/privacy` (FR-023): its own top-level path, readable signed out, without the forms. */
export const PRIVACY_ROUTES: Routes = [
    {
        path: '',
        title: 'Privacy policy · NASA Image Search',
        loadComponent: () => import('./pages/privacy-policy/privacy-policy.page').then(m => m.PrivacyPolicyPage),
    },
];
