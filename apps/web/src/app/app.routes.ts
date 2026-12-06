import { Routes } from '@angular/router';

import { SEARCH_ROW_EXTRA } from './core/ui/search-row-extra.token';

// Route files only lazy-load pages (root CLAUDE.md → Thin edges).
export const routes: Routes = [
    {
        path: '',
        // One lazy parent around every page (sync plan «Registration»): the query history and the
        // annotations live here, with sync keeping them in step, because a sign-out on /account must
        // remove the account's copy too (sync FR-021, FR-022). The viewer opens over the search page, so
        // the search and annotations domains load together and neither imports the other's routes.
        // Lazy: nothing of the three reaches the initial bundle. Every built page preloads them and its own
        // page (`scripts/first-page-preloads.mts` → `PAGE_ENTRIES`, perf item 1) — keep that list in step.
        loadChildren: () =>
            Promise.all([
                import('./features/search'),
                import('./features/annotations'),
                import('./features/sync'),
                import('./features/platform'),
            ]).then(([search, annotations, sync, platform]) => [
                {
                    path: '',
                    providers: [
                        // First: an account's copy waits for the session before anything shows it (sync FR-017).
                        ...sync.SYNC_GATE_PROVIDERS,
                        ...search.HISTORY_PROVIDERS,
                        ...annotations.ANNOTATIONS_PROVIDERS,
                        ...sync.SYNC_PROVIDERS,
                        // platform/pwa: connection, versions, saved-content clearing — reads the three above.
                        ...platform.PLATFORM_PROVIDERS,
                        // ADR-0015: "Images with polygons" after "Clear history" on the search page's row.
                        { provide: SEARCH_ROW_EXTRA, useValue: annotations.AnnotatedImagesControlComponent },
                    ],
                    children: [
                        // `/` and `/search`: the same search page (platform/prerender FR-003, Q4).
                        { path: '', children: search.SEARCH_ROUTES },
                        // auth/accounts: the forms and the account page; the privacy policy has its own
                        // short path (FR-023).
                        {
                            path: 'account',
                            loadChildren: () => import('./features/account').then(m => m.ACCOUNT_ROUTES),
                        },
                        {
                            path: 'privacy',
                            loadChildren: () => import('./features/account').then(m => m.PRIVACY_ROUTES),
                        },
                        // Last: any other address is "Page not found" at that address (typeahead FR-028).
                        // Inside this parent so the header's sign-out clears the account's copy there too.
                        // Client-rendered only: `app.routes.server.ts` → `**`.
                        { path: '**', children: search.NOT_FOUND_ROUTES },
                    ],
                },
            ]),
    },
];
