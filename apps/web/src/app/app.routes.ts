import { Routes } from '@angular/router';

// Route files only lazy-load pages (root CLAUDE.md → Thin edges).
export const routes: Routes = [
    { path: '', pathMatch: 'full', redirectTo: 'search' },
    { path: 'search', loadChildren: () => import('./features/search').then(m => m.SEARCH_ROUTES) },
];
