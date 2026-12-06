import { expect, Locator, Page, test } from './fixtures/test';

/** Set on `<html>` once the router's first navigation has ended and its page is drawn (`core/lifecycle/takeover.ts`). */
const APP_READY = 'html[data-app-ready]';

const heading = (page: Page): Locator => page.getByRole('heading', { level: 1, name: 'Page not found' });
const searchLink = (page: Page): Locator => page.getByRole('main').getByRole('link', { name: 'Go to search' });

/**
 * The browser's own line for the signed-out session check's 401 — the account mock's answer on every
 * page, logged by the browser, not by the app.
 */
const SIGNED_OUT_CHECK = /^Failed to load resource: .* 401 \(Unauthorized\)$/;

/** Every error the page reports: console errors (NG04002 among them) and uncaught exceptions. */
function errorsOf(page: Page): string[] {
    const errors: string[] = [];
    page.on('console', message => {
        if (message.type() === 'error' && !SIGNED_OUT_CHECK.test(message.text())) errors.push(message.text());
    });
    page.on('pageerror', error => errors.push(error.message));
    return errors;
}

test.describe('typeahead FR-028: an unknown address (changed 2026-12-06)', () => {
    for (const address of ['/nope', '/search/extra']) {
        test(`FR-028: ${address} shows "Page not found", keeps the address and the app is ready`, async ({ page }) => {
            const errors = errorsOf(page);
            await page.goto(address);

            await expect(heading(page)).toBeVisible();
            await expect(page.getByRole('main')).toContainText('There is no page at this address');
            await expect(searchLink(page)).toHaveAttribute('href', '/search');
            await expect(page.locator(APP_READY)).toHaveCount(1);
            await expect(page).toHaveTitle('Page not found · NASA Image Search');
            expect(new URL(page.url()).pathname).toBe(address);
            expect(errors).toEqual([]);
        });
    }

    test('FR-028: the link is reached with Tab and followed with Enter, to the search page', async ({ page }) => {
        await page.goto('/nope');
        await expect(heading(page)).toBeFocused();

        await page.keyboard.press('Tab');
        await expect(searchLink(page)).toBeFocused();
        await page.keyboard.press('Enter');

        await expect(page).toHaveURL(/\/search$/);
        await expect(page.getByRole('combobox', { name: /search phrase/i })).toBeVisible();
        await expect(page).toHaveTitle('NASA Image Search');
    });

    test('FR-028: at 360 px wide nothing scrolls sideways', async ({ page }) => {
        await page.setViewportSize({ width: 360, height: 740 });
        await page.goto('/nope');
        await expect(heading(page)).toBeVisible();
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBe(0);
    });
});
