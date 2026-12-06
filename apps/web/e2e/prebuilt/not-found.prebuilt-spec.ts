import { expect, test } from '../fixtures/test';

import { APP_READY } from './app-scripts';

/**
 * typeahead FR-028 on the production build: an unknown address is not prebuilt (platform/prerender
 * FR-004), so the host answers it with the client index and the app draws "Page not found" there,
 * keeping the address — before the fix the page stayed empty and the app never became ready.
 */
test.describe('typeahead FR-028: an unknown address on the built app', () => {
    test('FR-028: /nope shows "Page not found" with the address kept and the app ready', async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {
            // The signed-out session check's 401 is logged by the browser on every page, not by the app.
            if (message.type() === 'error' && !/^Failed to load resource: .* 401 /.test(message.text()))
                errors.push(message.text());
        });

        await page.goto('/nope');

        await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(page).toHaveTitle('Page not found · NASA Image Search');
        expect(new URL(page.url()).pathname).toBe('/nope');
        expect(errors).toEqual([]);
    });
});
