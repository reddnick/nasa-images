import { expect, Page, test } from '../fixtures/test';

import { blockAppScripts } from './app-scripts';

const SCRIPTS_MESSAGE = 'Searching needs scripts to be enabled in your browser.';

/**
 * The FR-017 message is a `<noscript>`, whose text Playwright's text and role locators skip; it is found
 * by its element, and shown when the element has a box.
 */
async function expectScriptsMessage(page: Page, isShown: boolean): Promise<void> {
    const message = page.locator('app-search-page noscript');
    if (isShown) await expect(message).toBeVisible();
    else await expect(message).toBeHidden();
    expect(await message.evaluate(element => element.textContent.trim())).toBe(SCRIPTS_MESSAGE);
}

/** Relative luminance (WCAG) of a computed `rgb()` / `rgba()` colour, 0 (black) to 1 (white). */
function luminance(color: string): number {
    const [r = 0, g = 0, b = 0] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const channel = (value: number): number => {
        const c = value / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

async function colours(page: Page): Promise<{ background: number; text: number }> {
    const [background, text] = await page.evaluate(() => {
        const styles = getComputedStyle(document.body);
        return [styles.backgroundColor, getComputedStyle(document.querySelector('main') ?? document.body).color];
    });
    return { background: luminance(background), text: luminance(text) };
}

test.describe('platform/prerender: without scripts (User Story 4, SC-008)', () => {
    test.describe('JavaScript disabled', () => {
        test.use({ javaScriptEnabled: false });

        test('FR-017: the privacy policy is readable in full and its link to the search page works', async ({
            page,
        }) => {
            await page.goto('/privacy');
            await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
            await expect(page.getByRole('heading', { level: 2, name: 'Contact' })).toBeVisible();
            await expect(page.getByText('Your search history and your shapes stay in your browser')).toBeVisible();

            await page.getByRole('link', { name: 'NASA Image Search' }).click();

            await expect(page).toHaveURL(/:\d+\/$/);
            await expectScriptsMessage(page, true);
        });

        test('FR-017: the search page is shown as built, plus the scripts message in the list area', async ({
            page,
        }) => {
            await page.goto('/search');
            await expect(page.getByRole('link', { name: 'NASA Image Search' })).toBeVisible();
            await expect(page.getByRole('combobox', { name: 'Search phrase' })).toBeVisible();
            await expect(page.getByText('Search the NASA image library')).toBeVisible();
            await expectScriptsMessage(page, true);
            await expect(page.getByText('The app could not load')).toBeHidden();
        });
    });

    test.describe('scripts on, the app blocked', () => {
        test.use({ colorScheme: 'dark' });

        test('FR-006: the dark colour scheme is dark at the first paint, before the app runs', async ({ page }) => {
            await blockAppScripts(page);
            await page.goto('/search', { waitUntil: 'commit' });
            await expect(page.getByRole('combobox', { name: 'Search phrase' })).toBeVisible();
            const { background, text } = await colours(page);
            expect(background).toBeLessThan(0.1);
            expect(text).toBeGreaterThan(0.5);
            await expectScriptsMessage(page, false);
        });

        test('FR-007: no web font to wait for — the text is drawn with the system font', async ({ page }) => {
            await blockAppScripts(page);
            await page.goto('/search');
            await expect(page.getByText('Search the NASA image library')).toBeVisible();
            expect(await page.evaluate(() => document.fonts.size)).toBe(0);
        });
    });
});
