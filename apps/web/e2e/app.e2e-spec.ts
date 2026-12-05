import { mockNasa } from './fixtures/nasa';
import { expect, test } from './fixtures/test';

test.describe('app shell', () => {
    test('opens on the search page with the field focused and no network call yet', async ({ page }) => {
        const nasa = await mockNasa(page, {});
        await page.goto('/');
        // platform/prerender FR-003 (Q4): the root is the search page itself and keeps its address.
        await expect(page).toHaveURL(/:\d+\/$/);
        await expect(page.getByRole('link', { name: 'NASA Image Search' })).toBeVisible();
        await expect(page.getByRole('combobox', { name: /search phrase/i })).toBeFocused();
        expect(nasa.requests).toHaveLength(0);
    });

    test('platform/prerender FR-003: /search is the same page at its own address', async ({ page }) => {
        await page.goto('/search');
        await expect(page).toHaveURL(/\/search$/);
        await expect(page.getByRole('combobox', { name: /search phrase/i })).toBeFocused();
    });
});
