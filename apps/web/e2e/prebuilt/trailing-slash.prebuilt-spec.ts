import { mockNasa } from '../fixtures/nasa';
import { expect, test } from '../fixtures/test';

import { APP_READY, holdMain } from './app-scripts';

/**
 * QA 2026-12-06 BUG 2: on `/search/` and `/privacy/` the preloads resolved under the path and 404ed,
 * which set off the one-time reload (FR-018) and lost what was typed (FR-010). The same prebuilt page must
 * work at its address with a trailing slash (FR-003).
 */
test.describe('platform/prerender: the prebuilt pages at their trailing-slash addresses', () => {
    for (const address of ['/search/', '/privacy/']) {
        test(`QA BUG 2: ${address} loads once, with no 404`, async ({ page }) => {
            await mockNasa(page, {});
            const missing: string[] = [];
            const documents: string[] = [];
            page.on('response', response => {
                if (response.status() === 404) missing.push(response.url());
            });
            page.on('request', request => {
                if (request.isNavigationRequest() && request.frame() === page.mainFrame())
                    documents.push(request.url());
            });

            await page.goto(address);
            await expect(page.locator(APP_READY)).toHaveCount(1);

            expect(missing).toEqual([]);
            expect(documents).toHaveLength(1);
        });
    }

    test('QA BUG 2, FR-010: "moon" typed on /search/ before takeover is kept and searched once', async ({ page }) => {
        const nasa = await mockNasa(page, { moon: { total: 120 } });
        const held = await holdMain(page);
        await page.goto('/search/', { waitUntil: 'commit' });
        const field = page.getByRole('combobox', { name: 'Search phrase' });
        await expect(field).toBeVisible();
        await field.pressSequentially('moon');

        held.release();

        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(page.getByRole('listbox', { name: /results/i })).toBeVisible();
        await expect(field).toHaveValue('moon');
        expect(nasa.requestsFor('moon')).toBe(1);
    });
});
