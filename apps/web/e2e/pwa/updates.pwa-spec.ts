import { mockNasa } from '../fixtures/nasa';
import { expect, Locator, Page, test } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

import { completeOneVisit, mainOfBuild, mainOfPage, serveBuild, setOnline } from './pwa';

const HISTORY = {
    version: 1,
    entries: [{ phrase: 'moon landing', firstUsedAt: 1, lastUsedAt: 2, useCount: 1, openCount: 0, lastMatchCount: 3 }],
};
const notice = (page: Page): Locator => page.getByRole('status').filter({ hasText: 'New version available.' });

/** A tab of the app on build A, with a history to keep. */
async function openTab(page: Page): Promise<void> {
    await page.addInitScript(history => {
        if (localStorage.getItem('nasa-search.history.v1') === null) {
            localStorage.setItem('nasa-search.history.v1', JSON.stringify(history));
        }
    }, HISTORY);
    await page.goto('/');
    await expect(page.locator(APP_READY)).toHaveCount(1);
    // The field starts focused and, with a history, suggesting (query-history US2-7) — an open list holds
    // a switch back (FR-015). Close it, as a user who moved on would.
    await closeSuggestions(page);
}

async function closeSuggestions(page: Page): Promise<void> {
    const suggestions = page.getByRole('listbox', { name: /suggestions/i });
    await expect(suggestions).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(suggestions).toBeHidden();
}

/**
 * platform/pwa User Story 3 (FR-013–FR-016, SC-006) with builds A and B, in Chromium (T680): B is
 * released while tabs of A are open; a reload makes the worker and the app check (FR-013).
 */
test.describe('platform/pwa: a new version arrives without breaking work', () => {
    test.beforeEach(async ({ page, context, browserName }) => {
        test.skip(
            browserName !== 'chromium',
            'Chromium only: its routes alone reach the worker (T680); the rest is the manual matrix (T698)',
        );
        await serveBuild(page, 'a');
        await mockNasa(context, {});
    });

    test.afterEach(async ({ page }) => serveBuild(page, 'a'));

    test('User Story 3 scenarios 1, 3, 4: the notice appears; Reload applies B in every tab; history kept', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const other = await context.newPage();
        await openTab(other);
        expect(await mainOfPage(page)).toBe(mainOfBuild('a'));

        await serveBuild(page, 'b');
        await page.reload();
        await expect(notice(page)).toBeVisible({ timeout: 20_000 });
        await expect(notice(other)).toBeVisible();

        await notice(page).getByRole('button', { name: 'Reload' }).click();
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));
        await expect.poll(() => mainOfPage(other), { timeout: 20_000 }).toBe(mainOfBuild('b'));
        await expect(notice(page)).toBeHidden();
        expect(await other.evaluate(() => localStorage.getItem('nasa-search.history.v1'))).toContain('moon landing');
    });

    test('FR-015, User Story 3 scenario 2: a tab with its suggestion list open waits, then switches once it closes', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const busy = await context.newPage();
        await openTab(busy);
        await busy.getByRole('combobox', { name: 'Search phrase' }).fill('m');
        await expect(busy.getByRole('listbox', { name: /suggestions/i })).toBeVisible();

        await serveBuild(page, 'b');
        await page.reload();
        await notice(page).getByRole('button', { name: 'Reload' }).click({ timeout: 20_000 });
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));

        await expect(busy.getByRole('status').filter({ hasText: 'Updating when you finish…' })).toBeVisible();
        expect(await mainOfPage(busy)).toBe(mainOfBuild('a'));
        await busy.keyboard.press('Escape');
        await expect.poll(() => mainOfPage(busy), { timeout: 20_000 }).toBe(mainOfBuild('b'));
    });

    test('FR-014, User Story 3 scenario 6: a dismissed notice goes in every tab, and the next start runs B with no notice', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const other = await context.newPage();
        await openTab(other);
        await serveBuild(page, 'b');
        await page.reload();
        await expect(notice(page)).toBeVisible({ timeout: 20_000 });

        await notice(page).getByRole('button', { name: 'Dismiss' }).click();
        await expect(notice(page)).toBeHidden();
        await expect(notice(other)).toBeHidden();

        await other.close();
        await page.close();
        const next = await context.newPage();
        await next.goto('/');
        await expect(next.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(next)).toBe(mainOfBuild('b'));
        await next.waitForTimeout(2_000);
        await expect(notice(next)).toBeHidden();
    });

    test('FR-014, FR-016: a new tab opened next to an old one starts on B, and the old tab follows it', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        await serveBuild(page, 'b');
        await page.reload();
        await expect(notice(page)).toBeVisible({ timeout: 20_000 });
        // FR-015 (changed 2026-12-06): the list the start-up focus opened is untouched — it holds nothing back.
        await expect(page.getByRole('listbox', { name: /suggestions/i })).toBeVisible();

        const fresh = await context.newPage();
        await fresh.goto('/');
        await expect(fresh.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(fresh)).toBe(mainOfBuild('b'));
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));
    });

    test('FR-013, User Story 3 scenario 5: offline, the version on the device starts; its failed check shows nothing', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        await serveBuild(page, 'b');
        await setOnline(context, false);
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(page)).toBe(mainOfBuild('a'));
        await page.waitForTimeout(2_000);
        await expect(notice(page)).toBeHidden();
        await setOnline(context, true);
    });
});
