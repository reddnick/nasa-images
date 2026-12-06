import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mockNasa } from '../fixtures/nasa';
import { expect, test } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

import { completeOneVisit, serveBuild, setOnline } from './pwa';

const APP_FILE = /\/(main|chunk|polyfills|styles)-[\w-]+\.(js|css)$|\.html$/;

/** platform/pwa User Story 1, FR-001–FR-004, SC-001 (requests) and SC-003 (offline start). */
test.describe('platform/pwa: the app on the device', () => {
    test.beforeEach(async ({ page }) => serveBuild(page, 'a'));

    test('SC-001, FR-001: a repeat visit downloads nothing of the app; only the search goes to the network', async ({
        page,
        context,
        browserName,
    }) => {
        test.skip(
            browserName !== 'chromium',
            'Chromium only: its routes alone reach the worker (T680); the rest is the manual matrix (T698)',
        );
        const nasa = await mockNasa(context, { moon: { total: 3 } });
        await completeOneVisit(page);

        const fromNetwork: string[] = [];
        const fromDevice: string[] = [];
        page.on('response', response => {
            if (!APP_FILE.test(new URL(response.url()).pathname)) return;
            (response.fromServiceWorker() ? fromDevice : fromNetwork).push(response.url());
        });
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await page.getByRole('combobox', { name: 'Search phrase' }).fill('moon');
        await expect(page.getByRole('option').first()).toBeVisible();

        expect(fromNetwork).toEqual([]);
        expect(fromDevice.length).toBeGreaterThan(0);
        expect(nasa.requestsFor('moon')).toBe(1);
    });

    test('FR-004, FR-023: the worker stores no NASA answer and no answer of our API', async ({
        page,
        context,
        browserName,
    }) => {
        test.skip(
            browserName !== 'chromium',
            'Chromium only: its routes alone reach the worker (T680); the rest is the manual matrix (T698)',
        );
        await mockNasa(context, { moon: { total: 3 } });
        await completeOneVisit(page);
        await page.getByRole('combobox', { name: 'Search phrase' }).fill('moon');
        await expect(page.getByRole('option').first()).toBeVisible();

        const cached = await page.evaluate(async () => {
            const urls: string[] = [];
            for (const name of await caches.keys()) {
                for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
            }
            return urls;
        });
        expect(cached.length).toBeGreaterThan(0);
        expect(cached.filter(url => url.includes('nasa.gov') || url.includes('/api/'))).toEqual([]);
    });

    test('FR-002, User Story 1 scenario 2: offline, a screen never opened online appears from the device', async ({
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
        await setOnline(context, false);

        await page.goto('/account/sign-in');
        await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
        await page.goto('/privacy');
        await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
    });

    test('SC-003, User Story 3 scenario 5: with the network gone, the app starts from the device with its history in under 2 s, 20 starts out of 20 across restarts', async ({
        playwright,
        browserName,
    }) => {
        test.setTimeout(180_000);
        const browserType = { chromium: playwright.chromium, firefox: playwright.firefox, webkit: playwright.webkit }[
            browserName
        ];
        const profile = mkdtempSync(join(tmpdir(), 'pwa-profile-'));
        const open = (): ReturnType<typeof browserType.launchPersistentContext> =>
            browserType.launchPersistentContext(profile, { baseURL: 'http://localhost:4500', serviceWorkers: 'allow' });
        try {
            const first = await open();
            const page = first.pages()[0] ?? (await first.newPage());
            await page.goto('/');
            await page.evaluate(() => {
                const entry = {
                    phrase: 'moon landing',
                    firstUsedAt: 1,
                    lastUsedAt: 2,
                    useCount: 1,
                    openCount: 0,
                    lastMatchCount: 3,
                };
                localStorage.setItem('nasa-search.history.v1', JSON.stringify({ version: 1, entries: [entry] }));
            });
            await completeOneVisit(page);
            await serveBuild(page, 'down');
            await first.close();

            const times: number[] = [];
            for (let attempt = 0; attempt < 20; attempt++) {
                const context = await open();
                const tab = context.pages()[0] ?? (await context.newPage());
                const start = Date.now();
                await tab.goto('/', { waitUntil: 'commit' });
                await expect(
                    tab.getByRole('listbox', { name: /suggestions/i }).getByRole('option', { name: /moon landing/ }),
                ).toBeVisible();
                times.push(Date.now() - start);
                await context.close();
            }
            test.info().annotations.push({ type: 'SC-003 offline start (ms)', description: times.join(', ') });
            process.stdout.write(`SC-003 ${browserName} offline start ms: ${times.join(', ')}\n`);
            expect(times.filter(ms => ms >= 2000)).toEqual([]);
        } finally {
            const reset = await playwright.request.newContext({ baseURL: 'http://localhost:4500' });
            await reset.get('/__build/a');
            await reset.dispose();
            rmSync(profile, { recursive: true, force: true });
        }
    });

    test('QA 2026-12-06 re-test BUG 1, spec Edge Cases (changed 2026-12-06): after a first visit cut short while the app was being put on the device, the next online visit makes it ready offline', async ({
        page,
        context,
        browserName,
    }) => {
        test.skip(browserName !== 'chromium', "Chromium only: its routes alone reach the worker's requests (T680)");
        test.setTimeout(90_000);
        const driverState = (): Promise<string> =>
            page
                .evaluate(() => fetch('/ngsw/state').then(response => response.text()))
                .then(text => text.split('\n').find(line => line.startsWith('Driver state:')) ?? '')
                .catch(() => '');

        // The first visit: the connection fails while the worker downloads the app (its requests only).
        await context.route('**/chunk-*.js', route =>
            route.request().serviceWorker() ? route.fulfill({ status: 504, body: '' }) : route.fallback(),
        );
        await page.goto('/');
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active !== null, undefined, {
            timeout: 30_000,
        });
        await page.waitForTimeout(4_000);
        await context.unroute('**/chunk-*.js');

        // The next visit, online and complete.
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect.poll(driverState, { timeout: 30_000 }).toMatch(/^Driver state: NORMAL/);

        await setOnline(context, false);
        const offline = await context.newPage();
        await offline.goto('/');
        await expect(offline.locator(APP_READY)).toHaveCount(1);
    });
});
