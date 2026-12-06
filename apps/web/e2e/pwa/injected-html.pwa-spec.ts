import { mockNasa } from '../fixtures/nasa';
import { expect, type Page, test } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

import { completeOneVisit, mainOfBuild, mainOfPage, serveBuild } from './pwa';

/** Switches the server's HTML answers to end the way Netlify's free plan ends them, or back to plain. */
async function serveHtml(page: Pick<Page, 'request'>, mode: 'netlify' | 'plain'): Promise<void> {
    const response = await page.request.get(`/__html/${mode}`);
    expect(await response.text()).toBe(mode);
}

/** The worker's own report (`/ngsw/state`): its driver state line, e.g. `Driver state: NORMAL ((nominal))`. */
function driverState(page: Page): Promise<string> {
    return page
        .evaluate(() => fetch('/ngsw/state').then(response => response.text()))
        .then(text => text.split('\n').find(line => line.startsWith('Driver state:')) ?? '')
        .catch(() => '');
}

/** The tasks the worker keeps for its next idle moment (`/ngsw/state`, «Task queue»): a revalidation among them. */
function idleTasks(page: Page): Promise<string[]> {
    return page
        .evaluate(() => fetch('/ngsw/state').then(response => response.text()))
        .then(text => (text.split('Task queue:\n')[1] ?? '').split('\n').filter(line => line.startsWith(' * ')))
        .catch(() => ['(no answer)']);
}

/**
 * Production 2026-12-07 (HANDOFF Known issues): Netlify's free plan appends its badge to every HTML answer, so
 * the HTML the worker downloads never matches the build. platform/pwa FR-001, FR-005, SC-001, SC-003 and
 * prerender FR-019 must hold anyway — the worker keeps its HTML without checking its content (plan «Service
 * worker»). The server here appends a badge that changes on every answer, so no build could predict it.
 */
test.describe('platform/pwa: the app on the device when the host appends to every HTML answer', () => {
    test.beforeEach(async ({ page }) => {
        await serveBuild(page, 'a');
        await serveHtml(page, 'netlify');
    });

    test.afterEach(async ({ page }) => {
        await serveBuild(page, 'a');
        await serveHtml(page, 'plain');
    });

    test('FR-001, SC-003: after one visit the worker is NORMAL, and with the network gone the app starts from the device', async ({
        page,
        context,
    }) => {
        await completeOneVisit(page);
        await expect.poll(() => driverState(page), { timeout: 30_000 }).toMatch(/^Driver state: NORMAL/);
        expect(await page.content()).toContain('/.netlify/scripts/hud');

        await serveBuild(page, 'down');
        const offline = await context.newPage();
        await offline.goto('/');
        await expect(offline.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(offline)).toBe(mainOfBuild('a'));
        await offline.goto('/privacy');
        await expect(offline.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
    });

    test('FR-013, FR-014: a new version installs too, and offline a new tab starts on it whole — its page and its files', async ({
        page,
        context,
        browserName,
    }) => {
        test.skip(
            browserName !== 'chromium',
            'Chromium only: its routes alone reach the worker (T680); the rest is the manual matrix (T698)',
        );
        await mockNasa(context, {});
        await completeOneVisit(page);
        await expect.poll(() => driverState(page), { timeout: 30_000 }).toMatch(/^Driver state: NORMAL/);

        await serveBuild(page, 'b');
        await page.reload();
        await expect(page.getByRole('status').filter({ hasText: 'New version available.' })).toBeVisible({
            timeout: 20_000,
        });
        await expect.poll(() => driverState(page)).toMatch(/^Driver state: NORMAL/);

        await serveBuild(page, 'down');
        const offline = await context.newPage();
        await offline.goto('/');
        await expect(offline.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(offline)).toBe(mainOfBuild('b'));
    });

    test('SC-001, FR-013: a repeat visit makes the worker download no page again, and a new version leaves the pages of the one before as they were', async ({
        page,
        context,
        browserName,
    }) => {
        test.skip(
            browserName !== 'chromium',
            "Chromium only: it alone reports the worker's own requests (T680); the rest is the manual matrix (T698)",
        );
        await mockNasa(context, {});
        const pagesFetchedByWorker: string[] = [];
        context.on('request', request => {
            const path = new URL(request.url()).pathname;
            if (request.serviceWorker() !== null && path.endsWith('.html')) pagesFetchedByWorker.push(path);
        });
        await completeOneVisit(page);
        await expect.poll(() => driverState(page), { timeout: 30_000 }).toMatch(/^Driver state: NORMAL/);

        // The worker serves its page and, were the page stale by its Cache-Control, fetches it again when idle.
        pagesFetchedByWorker.length = 0;
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect.poll(() => idleTasks(page), { timeout: 45_000 }).toEqual([]);
        expect(pagesFetchedByWorker).toEqual([]);

        // B arrives: its version gets B's pages; A's version keeps A's — never B's page over A's scripts.
        await serveBuild(page, 'b');
        await page.reload();
        await expect(page.getByRole('status').filter({ hasText: 'New version available.' })).toBeVisible({
            timeout: 20_000,
        });
        await expect.poll(() => idleTasks(page), { timeout: 45_000 }).toEqual([]);
        const storedIndexMains = await page.evaluate(async () => {
            const mains: string[] = [];
            for (const name of await caches.keys()) {
                const stored = await (await caches.open(name)).match('/index.csr.html');
                if (stored) mains.push(/main-[\w-]+\.js/.exec(await stored.text())?.[0] ?? '');
            }
            return mains.sort();
        });
        expect(storedIndexMains).toEqual([mainOfBuild('a'), mainOfBuild('b')].sort());
    });
});
