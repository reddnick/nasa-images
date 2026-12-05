import { mockNasa } from '../fixtures/nasa';
import { expect, Locator, Page, test } from '../fixtures/test';

import { APP_READY, blockAppScripts, holdMain } from './app-scripts';

const T0 = new Date('2026-12-05T10:00:00Z').getTime();

const failure = (page: Page): Locator => page.getByRole('alert').filter({ hasText: 'The app could not load' });

/** The page's clock stands still from before the page loads, so the 10 s are counted exactly. */
async function stopTime(page: Page): Promise<void> {
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0 + 1_000);
}

test.describe('platform/prerender FR-013: the app never arrives (User Story 4)', () => {
    test('the message shows 10 s after the page, not at 9.9 s, and Reload reloads', async ({ page }) => {
        await blockAppScripts(page);
        await stopTime(page);
        await page.goto('/search');
        await expect(page.getByRole('combobox', { name: 'Search phrase' })).toBeVisible();

        await page.clock.runFor(9_900);
        await expect(failure(page)).toBeHidden();
        await page.clock.runFor(100);
        await expect(failure(page)).toBeVisible();

        const reloaded = page.waitForRequest(
            request => request.isNavigationRequest() && request.url().endsWith('/search'),
        );
        await failure(page).getByRole('button', { name: 'Reload' }).click();
        await reloaded;
    });

    test('an app usable within 10 s never shows it', async ({ page }) => {
        await mockNasa(page, {});
        await page.clock.install({ time: T0 });
        await page.goto('/search');
        await expect(page.locator(APP_READY)).toHaveCount(1);

        await page.clock.fastForward(20_000);

        await expect(failure(page)).toBeHidden();
    });

    test('shown, then the app arrives: the message goes away by itself', async ({ page }) => {
        await mockNasa(page, {});
        const held = await holdMain(page);
        await stopTime(page);
        await page.goto('/search', { waitUntil: 'commit' });
        await expect(page.getByRole('combobox', { name: 'Search phrase' })).toBeVisible();
        await page.clock.runFor(10_000);
        await expect(failure(page)).toBeVisible();

        held.release();
        await page.clock.resume();

        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(failure(page)).toBeHidden();
    });
});
