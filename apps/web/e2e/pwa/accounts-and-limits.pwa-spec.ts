import { mockNasa } from '../fixtures/nasa';
import {
    accountButton,
    drawTriangle,
    EMAIL,
    indicator,
    outboxSize,
    search,
    signedIn,
    signOutFromMenu,
    storedPhrases,
    suggestions,
} from '../fixtures/sync-journeys';
import { expect, Page, test } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

import { completeOneVisit, mockImageProxy, savedCount, serveBuild, setOnline } from './pwa';

const MB = 1024 * 1024;

/** Every URL in Cache Storage and every key of the Offline Store, with the store's total bytes. */
function deviceContents(page: Page): Promise<{ cached: string[]; saved: string[]; bytes: number }> {
    return page.evaluate(async () => {
        const cached: string[] = [];
        for (const name of await caches.keys()) {
            for (const request of await (await caches.open(name)).keys()) cached.push(request.url);
        }
        const rows = await new Promise<{ key: string; bytes: number }[]>(resolve => {
            const open = indexedDB.open('nasa-search-offline');
            open.onerror = (): void => resolve([]);
            open.onsuccess = (): void => {
                const db = open.result;
                if (!db.objectStoreNames.contains('entries')) {
                    db.close();
                    resolve([]);
                    return;
                }
                const all = db.transaction('entries').objectStore('entries').getAll();
                all.onsuccess = (): void => {
                    db.close();
                    resolve(all.result as { key: string; bytes: number }[]);
                };
            };
        });
        return { cached, saved: rows.map(row => row.key), bytes: rows.reduce((sum, row) => sum + row.bytes, 0) };
    });
}

/**
 * platform/pwa User Stories 5 and 6, FR-022–FR-028, FR-030, SC-007, SC-009, SC-010 in Chromium (T680),
 * with the account and sync mocks of the other suites.
 */
test.describe('platform/pwa: accounts offline and bounded saved content', () => {
    test.beforeEach(async ({ page, browserName }) => {
        test.skip(
            browserName !== 'chromium',
            'Chromium only: its routes alone reach the worker (T680); the rest is the manual matrix (T698)',
        );
        await serveBuild(page, 'a');
    });

    test('FR-022, User Story 5 scenario 1, SC-009, prerender SC-009: 20 offline starts of a signed-in device keep the account\'s history and "waiting — offline", never "not signed in"', async ({
        page,
        context,
        account,
        sync,
        syncServer,
    }) => {
        test.setTimeout(120_000);
        signedIn(account);
        syncServer.seedPhrase(EMAIL, 'moon landing');
        await mockNasa(context, {});
        await completeOneVisit(page);
        await expect.poll(() => storedPhrases(page)).toEqual(['moon landing']);
        // Offline emulation does not stop a worker's routed requests (Chromium): the mocks refuse them too.
        await setOnline(context, false);
        account.failAll(0);
        sync.failAll(0);

        const notSignedIn: number[] = [];
        for (let attempt = 0; attempt < 20; attempt++) {
            await page.reload();
            await expect(page.locator(APP_READY)).toHaveCount(1);
            await expect(indicator(page)).toHaveAccessibleName('Sync: Waiting — offline');
            if ((await accountButton(page).getAttribute('aria-label')) === 'Account: not signed in')
                notSignedIn.push(attempt);
        }
        await expect(suggestions(page).filter({ hasText: 'moon landing' })).toBeVisible();
        await expect(accountButton(page)).not.toHaveAccessibleName('Account: not signed in');
        expect(notSignedIn).toEqual([]);
    });

    test('FR-024 (changed 2026-12-06): after an offline start the account shows as unavailable, and offline it can still be signed out', async ({
        page,
        context,
        account,
        sync,
    }) => {
        signedIn(account);
        await mockNasa(context, {});
        await completeOneVisit(page);
        await setOnline(context, false);
        account.failAll(0);
        sync.failAll(0);
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(accountButton(page)).toHaveAccessibleName('Account: unavailable');

        await signOutFromMenu(page);
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        expect(account.requestsTo('DELETE', '/sessions/current')).toBe(0);

        account.failAll(null);
        await setOnline(context, true);
        await expect.poll(() => account.signedInAs).toBeNull();
    });

    test('FR-022: offline, signing in says it needs a connection and sends nothing', async ({
        page,
        context,
        account,
    }) => {
        await mockNasa(context, {});
        await completeOneVisit(page);
        await setOnline(context, false);
        await page.goto('/account/sign-in');
        await page.getByLabel('Email').fill(EMAIL);
        await page.getByLabel('Password', { exact: true }).fill('a long secret');
        const before = account.requests.length;
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await expect(page.getByText('Signing in needs a connection.')).toBeVisible();
        expect(account.requests.length).toBe(before);
    });

    test('FR-024, FR-025, SC-010, User Story 5 scenario 4: signing out offline empties the device at once; the server sign-out goes first at the next connection', async ({
        page,
        context,
        account,
    }) => {
        signedIn(account);
        await mockNasa(context, { moon: { total: 3 } });
        await mockImageProxy(context);
        await completeOneVisit(page);
        await expect(accountButton(page)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);
        await page.getByRole('combobox', { name: 'Search phrase' }).fill('moon');
        await expect(page.locator('#result-moon-0')).toBeVisible();
        await expect.poll(() => savedCount(page)).toBeGreaterThan(0);

        // Offline emulation does not stop a worker's routed requests (Chromium): the account mock refuses them too.
        await setOnline(context, false);
        account.failAll(0);
        await signOutFromMenu(page);
        // The search made offline-pending history change: the existing warning comes first (FR-024).
        const warning = page.getByRole('dialog', { name: 'Changes not sent yet' });
        await expect(warning).toBeVisible();
        await warning.getByRole('button', { name: 'Sign out anyway' }).click();
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        await expect.poll(() => savedCount(page)).toBe(0);
        expect(account.requestsTo('DELETE', '/sessions/current')).toBe(0);

        // It survives a restart while still offline, and the device stays signed out.
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(accountButton(page)).not.toHaveAccessibleName(`Account: signed in as ${EMAIL}`);

        // Back online: the first request to reach the account is the sign-out it was owed.
        account.failAll(null);
        const from = account.requests.length;
        await setOnline(context, true);
        await page.reload();
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        const after = account.requests.slice(from).map(request => `${request.method} ${request.path}`);
        expect(after[0]).toBe('DELETE /sessions/current');
        expect(account.signedInAs).toBeNull();

        const contents = await deviceContents(page);
        expect(contents.cached.filter(url => url.includes('/api/'))).toEqual([]);
        expect(contents.saved).toEqual([]);
    });

    test('FR-026–FR-028, SC-007, User Story 6: saved images stay under 50 MB, the least recently used go first and the annotated image last', async ({
        page,
        context,
    }) => {
        test.setTimeout(120_000);
        await mockNasa(context, { moon: { total: 8 } });
        // Viewer images of 9 MB each through the proxy: seven of them pass the 50 MB budget.
        await context.route('**/api/v1/image-assets/**', route =>
            route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(9 * MB, 1) }),
        );
        await page.addInitScript(() => {
            if (localStorage.getItem('nasa-search.annotations.v1') !== null) return;
            const square = [
                { x: 200, y: 60 },
                { x: 300, y: 60 },
                { x: 300, y: 160 },
            ];
            localStorage.setItem(
                'nasa-search.annotations.v1',
                JSON.stringify({
                    version: 1,
                    images: [{ id: 'moon-0', frameWidth: 400, frameHeight: 300 }],
                    polygons: [
                        {
                            id: 'kept',
                            imageId: 'moon-0',
                            vertices: square,
                            rotation: 0,
                            colorIndex: 0,
                            order: 0,
                            createdAt: 1,
                        },
                    ],
                }),
            );
        });
        await completeOneVisit(page);
        await page.getByRole('combobox', { name: 'Search phrase' }).fill('moon');

        for (let index = 0; index < 7; index++) {
            await page.locator(`#result-moon-${index}`).click();
            await expect(page.getByRole('dialog')).toBeVisible();
            await expect.poll(async () => (await deviceContents(page)).saved).toContain(`image:moon-${index}`);
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toBeHidden();
        }

        const { saved, bytes } = await deviceContents(page);
        expect(bytes).toBeLessThanOrEqual(50 * MB);
        expect(saved).toContain('image:moon-0');
        expect(saved).not.toContain('image:moon-1');
        expect(await page.evaluate(() => localStorage.getItem('nasa-search.annotations.v1') ?? '')).toContain('"kept"');
        expect(await storedPhrases(page)).toEqual(['moon']);
    });

    test('FR-030: once the app is closed, nothing more is sent', async ({ page, context, account }) => {
        signedIn(account);
        await mockNasa(context, {});
        await completeOneVisit(page);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Up to date');

        const afterClose: string[] = [];
        await page.close();
        context.on('request', request => afterClose.push(request.url()));
        await new Promise(resolve => setTimeout(resolve, 3_000));
        expect(afterClose).toEqual([]);
    });

    test('QA 2026-12-06 BUG 1: after an offline start, signing out with changes still waiting shows the warning first', async ({
        page,
        context,
        account,
        sync,
    }) => {
        signedIn(account);
        await mockNasa(context, { moon: { total: 3 } });
        await completeOneVisit(page);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Up to date');
        sync.failAll(0);
        await search(page, 'moon');
        await expect.poll(() => outboxSize(page)).toBeGreaterThan(0);

        await setOnline(context, false);
        account.failAll(0);
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(accountButton(page)).toHaveAccessibleName('Account: unavailable');
        await signOutFromMenu(page);
        const warning = page.getByRole('dialog', { name: 'Changes not sent yet' });
        await expect(warning).toBeVisible();
        expect(await outboxSize(page)).toBeGreaterThan(0);
        await warning.getByRole('button', { name: 'Sign out anyway' }).click();
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
    });

    test('QA 2026-12-06 BUG 4: signed in, a start offline after the app was closed up to date shows "waiting — offline"', async ({
        page,
        context,
        account,
        sync,
    }) => {
        signedIn(account);
        await mockNasa(context, {});
        await completeOneVisit(page);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Up to date');
        await page.close();

        await setOnline(context, false);
        account.failAll(0);
        sync.failAll(0);
        const next = await context.newPage();
        await next.goto('/');
        await expect(next.locator(APP_READY)).toHaveCount(1);
        await expect(indicator(next)).toHaveAccessibleName('Sync: Waiting — offline');
    });

    test('QA 2026-12-06 BUG 5: started offline with changes waiting, they are sent within 10 s of the connection returning', async ({
        page,
        context,
        account,
        sync,
    }) => {
        signedIn(account);
        await mockNasa(context, { moon: { total: 3 } });
        await completeOneVisit(page);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Up to date');
        sync.failAll(0);
        await search(page, 'moon');
        await expect.poll(() => outboxSize(page)).toBeGreaterThan(0);
        await page.close();

        await setOnline(context, false);
        account.failAll(0);
        const next = await context.newPage();
        await next.goto('/');
        await expect(next.locator(APP_READY)).toHaveCount(1);
        await expect(accountButton(next)).toHaveAccessibleName('Account: unavailable');

        account.failAll(null);
        sync.failAll(null);
        await setOnline(context, true);
        await expect.poll(() => outboxSize(next), { timeout: 10_000 }).toBe(0);
        await expect(indicator(next)).toHaveAccessibleName('Sync: Up to date');
    });

    test('QA 2026-12-06 BUG 6: signed in, a change made after the connection drops keeps "waiting — offline" and sends nothing', async ({
        page,
        context,
        account,
        sync,
    }) => {
        signedIn(account);
        await mockNasa(context, { moon: { total: 3 } });
        await mockImageProxy(context);
        await completeOneVisit(page);
        // Online: the first image opens, so it is saved for the drawing offline.
        await search(page, 'moon');
        await page.locator('#result-moon-0').click();
        await expect(page.getByRole('dialog', { name: /moon image 0$/i }).locator('img')).toBeVisible();
        await expect.poll(() => savedCount(page)).toBeGreaterThan(1);
        await page.keyboard.press('Escape');
        await expect(indicator(page)).toHaveAccessibleName('Sync: Up to date');
        await expect.poll(() => outboxSize(page)).toBe(0);
        const sent: string[] = [];
        context.on('request', request => {
            if (request.method() === 'POST' && request.url().includes('/api/v1/sync/changes')) sent.push(request.url());
        });

        await setOnline(context, false);
        account.failAll(0);
        sync.failAll(0);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Waiting — offline');
        await drawTriangle(page);
        await expect.poll(() => outboxSize(page)).toBeGreaterThan(0);
        await page.waitForTimeout(2_500);
        await expect(indicator(page)).toHaveAccessibleName('Sync: Waiting — offline');
        expect(sent).toEqual([]);
    });
});
