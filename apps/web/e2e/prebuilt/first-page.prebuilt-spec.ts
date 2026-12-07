import { expect, test } from '../fixtures/test';

import { blockAppScripts } from './app-scripts';

test.describe('platform/prerender: the first page before any of the app runs (User Story 1)', () => {
    test('FR-001: the header, the focused field and the hint are shown with the app blocked', async ({ page }) => {
        await blockAppScripts(page);
        await page.goto('/search');
        await expect(page.getByRole('link', { name: 'NASA Image Search' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Account: checking sign-in' })).toBeDisabled();
        const field = page.getByRole('combobox', { name: 'Search phrase' });
        await expect(field).toBeVisible();
        await expect(field).toBeFocused();
        await expect(page.getByText('Search the NASA image library')).toBeVisible();
        // FR-001 (changed 2026-12-06): the hint is its title alone.
        await expect(page.getByText('Results appear as you type')).toHaveCount(0);
    });

    test('FR-003: / and /search are the same page, each in one document request with no redirect', async ({ page }) => {
        await blockAppScripts(page);
        const documents: string[] = [];
        page.on('request', request => {
            if (request.resourceType() === 'document') documents.push(new URL(request.url()).pathname);
        });
        const pages: string[] = [];
        for (const address of ['/', '/search']) {
            const response = await page.goto(address);
            expect(response?.status()).toBe(200);
            expect(new URL(page.url()).pathname).toBe(address);
            await expect(page.getByRole('combobox', { name: 'Search phrase' })).toBeVisible();
            pages.push(await page.locator('app-root').innerText());
        }
        expect(documents).toEqual(['/', '/search']);
        expect(pages[0]).toBe(pages[1]);
    });

    test('FR-002: /privacy shows the whole policy before any of the app runs', async ({ page }) => {
        await blockAppScripts(page);
        await page.goto('/privacy');
        await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
        for (const heading of ['Without an account', 'Deleting everything', 'Contact']) {
            await expect(page.getByRole('heading', { level: 2, name: heading })).toBeVisible();
        }
        await expect(page).toHaveTitle('Privacy policy · NASA Image Search');
    });

    test('FR-004: /account/sign-in is not prebuilt and loads as before', async ({ page }) => {
        const response = await page.goto('/account/sign-in');
        expect(await response?.text()).toMatch(/<app-root[^>]*><\/app-root>/);
        await expect(page.getByLabel('Email')).toBeVisible();
    });
});
