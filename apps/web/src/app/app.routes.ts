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
                    { path: '', providers: annotations.ANNOTATIONS_PROVIDERS, children: search.SEARCH_ROUTES },
                ],
            ),
    },
];
