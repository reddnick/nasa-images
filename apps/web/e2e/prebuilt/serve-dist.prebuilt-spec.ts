import { expect, test } from '../fixtures/test';

/**
 * `e2e/perf/serve-dist.mts` serves as a static host would (review, 2026-12-06): a missing file with an
 * asset's extension is a 404 — a script or style that is gone must fail as a missing file (FR-018's one
 * reload depends on it), not arrive as the HTML page — while an address without one is the app's.
 */
test.describe('serve-dist: what a static host answers', () => {
    for (const path of [
        '/main-GONEGONE.js',
        '/styles-GONEGONE.css',
        '/missing.json',
        '/chunk-X.js.map',
        '/font.woff2',
        '/logo.svg',
        '/x.png',
    ]) {
        test(`a missing ${path.split('.').pop() ?? ''} file is a 404, not the HTML page`, async ({ request }) => {
            const response = await request.get(path);
            expect(response.status()).toBe(404);
            expect(response.headers()['content-type'] ?? '').not.toContain('text/html');
        });
    }

    test('an address without an extension still gets the client index (FR-004)', async ({ request }) => {
        const response = await request.get('/account/sign-in');
        expect(response.status()).toBe(200);
        expect(await response.text()).toMatch(/<app-root[^>]*><\/app-root>/);
    });

    test('a file that exists is served', async ({ request }) => {
        const response = await request.get('/favicon.ico');
        expect(response.status()).toBe(200);
    });
});
