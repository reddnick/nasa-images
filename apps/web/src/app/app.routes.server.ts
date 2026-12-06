import { RenderMode, ServerRoute } from '@angular/ssr';

/**
 * platform/prerender FR-001–FR-004: exactly the search page (at `/` and `/search`, Q4) and the privacy
 * policy are built in advance; every other address — the account forms, the account page, an unknown
 * address — is drawn in the browser as before, from `index.csr.html`.
 */
export const serverRoutes: ServerRoute[] = [
    { path: '', renderMode: RenderMode.Prerender },
    { path: 'search', renderMode: RenderMode.Prerender },
    { path: 'privacy', renderMode: RenderMode.Prerender },
    { path: '**', renderMode: RenderMode.Client },
];
