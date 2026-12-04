import { Routes } from '@angular/router';

// Route files only lazy-load pages (root CLAUDE.md → Thin edges).
export const routes: Routes = [
    { path: '', pathMatch: 'full', redirectTo: 'search' },
    {
        path: 'search',
        // The viewer opens over the search page, so both domains load together, lazily, and neither
        // imports the other's routes (polygon-editor plan § Web, as built 2026-12-03).
        loadChildren: () =>
            Promise.all([import('./features/search'), import('./features/annotations')]).then(
                ([search, annotations]) => [
                    {
                        path: '',
                        providers: [...search.HISTORY_PROVIDERS, ...annotations.ANNOTATIONS_PROVIDERS],
                        children: search.SEARCH_ROUTES,
                    },
                ],
            ),
    },
    // auth/accounts: the forms and the account page; the privacy policy has its own short path (FR-023).
    { path: 'account', loadChildren: () => import('./features/account').then(m => m.ACCOUNT_ROUTES) },
    { path: 'privacy', loadChildren: () => import('./features/account').then(m => m.PRIVACY_ROUTES) },
];
