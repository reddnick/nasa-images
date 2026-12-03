import { expect, test } from '@playwright/test';

import { mockNasa } from './fixtures/nasa';

test.describe('app shell', () => {
    test('opens on the search page with the field focused and no network call yet', async ({ page }) => {
        const nasa = await mockNasa(page, {});
        await page.goto('/');
        await expect(page).toHaveURL(/\/search$/);
        await expect(page.getByRole('link', { name: 'NASA Image Search' })).toBeVisible();
        await expect(page.getByRole('searchbox', { name: /search phrase/i })).toBeFocused();
        expect(nasa.requests).toHaveLength(0);
    });
});
