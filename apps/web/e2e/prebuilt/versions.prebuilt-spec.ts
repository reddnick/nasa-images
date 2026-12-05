import type { Route } from '@playwright/test';

import { mockNasa } from '../fixtures/nasa';
import { expect, Page, test } from '../fixtures/test';

import { APP_READY } from './app-scripts';

const MAIN = /\/main-[\w-]+\.js$/;

/** Every document the tab loads — the first visit and each reload. */
function documents(page: Page): string[] {
    const loads: string[] = [];
    page.on('request', request => {
        if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads.push(request.url());
    });
    return loads;
}

/** `main` is gone from the server for the first `times` requests — an old page naming a removed file. */
async function mainMissing(page: Page, times: number): Promise<void> {
    let left = times;
    await page.route(MAIN, (route: Route) => {
        if (left <= 0) return route.fallback();
        left--;
        return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
    });
}

test.describe('platform/prerender FR-018: the page and the app of one version', () => {
    test('a page whose main is gone reloads exactly once, then works', async ({ page }) => {
        await mockNasa(page, {});
        const loads = documents(page);
        await mainMissing(page, 1);

        await page.goto('/search');

        await expect(page.locator(APP_READY)).toHaveCount(1);
        expect(loads).toHaveLength(2);
        await expect(page.getByRole('combobox', { name: 'Search phrase' })).toBeFocused();
    });

    test('a second failure does not reload again: no loop, the FR-013 message instead', async ({ page }) => {
        const loads = documents(page);
        await mainMissing(page, Number.POSITIVE_INFINITY);
        await page.clock.install({ time: new Date('2026-12-05T10:00:00Z') });

        await page.goto('/search');
        await expect.poll(() => loads.length).toBe(2);
        await page.waitForLoadState('load');
        await page.clock.runFor(10_000);

        await expect(page.getByRole('alert').filter({ hasText: 'The app could not load' })).toBeVisible();
        expect(loads).toHaveLength(2);
        await expect(page.locator(APP_READY)).toHaveCount(0);
    });
});
