import AxeBuilder from '@axe-core/playwright';

import { mockNasa, NasaMock } from './fixtures/nasa';
import { expect, Page, test } from './fixtures/test';

const MOON_TOTAL = 20_299;

async function openSearch(page: Page, extra: Parameters<typeof mockNasa>[1] = {}): Promise<NasaMock> {
    const nasa = await mockNasa(page, { moon: { total: MOON_TOTAL }, mars: { total: 120 }, ...extra });
    await page.goto('/search');
    return nasa;
}

const field = (page: Page): ReturnType<Page['getByRole']> => page.getByRole('combobox', { name: /search phrase/i });
const listbox = (page: Page): ReturnType<Page['getByRole']> => page.getByRole('listbox', { name: /results/i });
const counts = (page: Page, loaded: string): ReturnType<Page['getByText']> =>
    page.getByText(new RegExp(`^\\s*${loaded} of 20,299\\s*$`));

test.describe('typeahead search', () => {
    test('SC-002: a 10-character phrase typed at 5 characters per second makes exactly one request', async ({
        page,
    }) => {
        const nasa = await openSearch(page, { 'moon lands': { total: 3 } });
        await field(page).pressSequentially('moon lands', { delay: 200 });
        await expect(listbox(page)).toBeVisible();
        await expect(page.getByRole('option')).toHaveCount(3);
        expect(nasa.requests).toEqual([{ phrase: 'moon lands', page: 1 }]);
    });

    test('FR-004: one character is too short and never searches', async ({ page }) => {
        const nasa = await openSearch(page);
        await field(page).fill('m');
        await expect(page.getByText(/type at least 2 characters/i)).toBeVisible();
        expect(nasa.requests).toHaveLength(0);
    });

    test('FR-004 (changed 2026-12-03): only letters and digits count — "a!" is too short and never searches', async ({
        page,
    }) => {
        const nasa = await openSearch(page);
        await field(page).fill('a!');
        await expect(page.getByText(/type at least 2 characters/i)).toBeVisible();
        await page.waitForTimeout(500); // past the typing pause, so a request would have been sent
        expect(nasa.requests).toHaveLength(0);
    });

    test('FR-020: a phrase that matches nothing shows the empty state with the phrase', async ({ page }) => {
        await openSearch(page);
        await field(page).fill('xqzv');
        // The live announcer (FR-027) repeats the text off-screen, so look inside the page itself.
        await expect(page.getByRole('main').getByText(/no results for .xqzv./i)).toBeVisible();
    });

    test('SC-003: coming back to a phrase inside the cache lifetime makes no request', async ({ page }) => {
        const nasa = await openSearch(page);
        await field(page).fill('moon');
        await expect(counts(page, '50')).toBeVisible();
        await field(page).fill('mars');
        await expect(page.getByText(/50 of 120/)).toBeVisible();
        await field(page).fill('moon');
        await expect(counts(page, '50')).toBeVisible();
        expect(nasa.requestsFor('moon')).toBe(1);
        expect(nasa.requestsFor('mars')).toBe(1);
    });

    test('FR-002: spelling and spacing differences are one search', async ({ page }) => {
        const nasa = await openSearch(page);
        await field(page).fill('Moon');
        await expect(counts(page, '50')).toBeVisible();
        await field(page).fill(' moon ');
        await page.waitForTimeout(700);
        expect(nasa.requestsFor('moon')).toBe(1);
    });

    test('SC-005: scrolling to the 1 000th row loads exactly 20 batches, none twice', async ({ page }) => {
        const nasa = await openSearch(page);
        await field(page).fill('moon');
        await expect(counts(page, '50')).toBeVisible();

        // 20 batches reach row 1 000; being within 40 rows of the end prefetches the 21st (FR-009, SC-005),
        // and with 1 050 loaded the same position is 50 rows from the end, so no 22nd follows.
        const box = listbox(page);
        for (let i = 0; i < 40 && nasa.requestsFor('moon') < 21; i++) {
            await box.evaluate(el => el.scrollTo(0, el.scrollHeight));
            await page.waitForTimeout(120);
        }
        await expect.poll(() => nasa.requestsFor('moon')).toBe(21);
        await expect(page.getByText(/^\s*1,050 of 20,299\s*$/)).toBeVisible();
        await page.waitForTimeout(500);

        const pages = nasa.requests.filter(r => r.phrase === 'moon').map(r => r.page);
        expect(pages).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
        expect(await page.getByRole('option').count()).toBeLessThan(60);
    });

    test('FR-017, FR-018, FR-019: a source that keeps failing shows the error after the retries, and Try again recovers', async ({
        page,
    }) => {
        const nasa = await openSearch(page, { comet: { total: 7, failFirst: [503, 503, 503] } });
        await field(page).fill('comet');
        await expect(page.getByRole('alert')).toBeVisible({ timeout: 10_000 });
        expect(nasa.requestsFor('comet')).toBe(3);

        nasa.set('comet', { total: 7 });
        await page.getByRole('button', { name: /try again/i }).click();
        await expect(page.getByRole('option')).toHaveCount(7);
    });

    test('FR-018: a lost connection becomes the offline error, not a blank page', async ({ page }) => {
        await openSearch(page, { nebula: { total: 7, failFirst: [0, 0, 0] } });
        await field(page).fill('nebula');
        await expect(page.getByRole('alert')).toContainText(/offline/i, { timeout: 10_000 });
    });

    test('FR-019: a failed later batch keeps the rows and retries only that batch', async ({ page }) => {
        const nasa = await mockNasa(page, { moon: { total: MOON_TOTAL } });
        await page.goto('/search');
        await field(page).fill('moon');
        await expect(counts(page, '50')).toBeVisible();

        nasa.set('moon', { total: MOON_TOTAL, failFirst: [503, 503, 503] });
        await listbox(page).evaluate(el => el.scrollTo(0, el.scrollHeight));
        await expect(page.getByRole('alert')).toBeVisible({ timeout: 10_000 });
        await expect(counts(page, '50')).toBeVisible();

        nasa.set('moon', { total: MOON_TOTAL });
        await page.getByRole('button', { name: /try again/i }).click();
        await expect(counts(page, '100')).toBeVisible();
    });

    test('SC-008, FR-024: the whole flow works with the keyboard alone', async ({ page }) => {
        await openSearch(page);
        await expect(field(page)).toBeFocused();
        await page.keyboard.type('moon');
        await expect(counts(page, '50')).toBeVisible();

        await page.keyboard.press('ArrowDown');
        await expect(listbox(page)).toBeFocused();
        await expect(listbox(page)).toHaveAttribute('aria-activedescendant', 'result-moon-0');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await expect(listbox(page)).toHaveAttribute('aria-activedescendant', 'result-moon-2');
        await expect(page.locator('#result-moon-2')).toHaveAttribute('aria-selected', 'true');

        await page.keyboard.press('End');
        await expect(listbox(page)).toHaveAttribute('aria-activedescendant', /result-moon-\d+/);

        await page.keyboard.press('Escape');
        await expect(field(page)).toBeFocused();
    });

    test('FR-025: no horizontal overflow at any size', async ({ page }) => {
        await openSearch(page);
        await field(page).fill('moon');
        await expect(counts(page, '50')).toBeVisible();
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
    });

    test('FR-026: colours follow the system light or dark preference', async ({ page }) => {
        await openSearch(page);
        await page.emulateMedia({ colorScheme: 'light' });
        const light = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        await page.emulateMedia({ colorScheme: 'dark' });
        const dark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(dark).not.toBe(light);
    });

    test('SC-007: no serious or critical accessibility violations with results shown', async ({ page }) => {
        await openSearch(page);
        await field(page).fill('moon');
        await expect(counts(page, '50')).toBeVisible();
        const results = await new AxeBuilder({ page }).analyze();
        const serious = results.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
        expect(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });
});
