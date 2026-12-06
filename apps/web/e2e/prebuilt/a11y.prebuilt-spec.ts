import AxeBuilder from '@axe-core/playwright';

import { expect, test } from '../fixtures/test';

import { blockAppScripts } from './app-scripts';

test.describe('platform/prerender SC-004: the prebuilt pages as shown, before the app takes over', () => {
    for (const [name, address, ready] of [
        ['the search page', '/search', 'Search the NASA image library'],
        ['the privacy policy', '/privacy', 'Privacy Policy'],
    ] as const) {
        for (const colorScheme of ['light', 'dark'] as const) {
            test(`${name} (${colorScheme}) has no serious or critical axe violation`, async ({ page }) => {
                await page.emulateMedia({ colorScheme });
                await blockAppScripts(page);
                await page.goto(address);
                await expect(page.getByText(ready, { exact: true })).toBeVisible();

                const results = await new AxeBuilder({ page }).analyze();

                const serious = results.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
                expect(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
            });
        }
    }
});
