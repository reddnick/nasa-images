import AxeBuilder from '@axe-core/playwright';

import { mockNasa, NasaMock } from './fixtures/nasa';
import { expect, Locator, Page, test } from './fixtures/test';

const STORAGE_KEY = 'nasa-search.history.v1';
const T0 = 1_700_000_000_000;

interface StoredEntry {
    readonly phrase: string;
    readonly firstUsedAt: number;
    readonly lastUsedAt: number;
    readonly useCount: number;
    readonly openCount: number;
    readonly lastMatchCount: number;
}

const entry = (phrase: string, lastUsedAt: number, useCount = 1): StoredEntry => ({
    phrase,
    firstUsedAt: lastUsedAt,
    lastUsedAt,
    useCount,
    openCount: 0,
    lastMatchCount: 3,
});

/** Most recent last, so the suggestions for an empty field read recent-first: mars rover, moon landing, moon. */
const SEEDED = [entry('moon', T0, 5), entry('moon landing', T0 + 1_000), entry('mars rover', T0 + 2_000)];

async function openSearch(page: Page, seeded: readonly StoredEntry[] = []): Promise<NasaMock> {
    const nasa = await mockNasa(page, {
        moon: { total: 20_299 },
        mars: { total: 120 },
        'moon landing': { total: 3 },
        'mars rover': { total: 5 },
    });
    if (seeded.length > 0) {
        // Runs on every navigation, including reloads — seed only a profile that is still empty.
        await page.addInitScript(
            ({ key, entries }) => {
                if (localStorage.getItem(key) === null) {
                    localStorage.setItem(key, JSON.stringify({ version: 1, entries }));
                }
            },
            { key: STORAGE_KEY, entries: seeded },
        );
    }
    await page.goto('/search');
    return nasa;
}

const field = (page: Page): Locator => page.getByRole('combobox', { name: /search phrase/i });
const panel = (page: Page): Locator => page.getByRole('listbox', { name: /suggestions/i });
const suggestions = (page: Page): Locator => panel(page).getByRole('option');
const results = (page: Page): Locator => page.getByRole('listbox', { name: /results/i });
const clearButton = (page: Page): Locator => page.getByRole('button', { name: /clear history/i });

/** Types the phrase and waits for *its* outcome — the first row names the phrase, so a stale list cannot satisfy this. */
async function search(page: Page, phrase: string): Promise<void> {
    await field(page).fill(phrase);
    await expect(page.getByText(`${phrase} image 0`).or(page.getByText(`No results for “${phrase}”`))).toBeVisible();
}

/** What the browser profile holds — written 250 ms after the last change, hence polled by the callers. */
function stored(page: Page): Promise<StoredEntry[]> {
    return page.evaluate((key: string) => {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as { entries: StoredEntry[] }).entries : [];
    }, STORAGE_KEY);
}

test.describe('query history', () => {
    test('SC-001: moon, xqzv, mars, moon leave two phrases, moon used twice', async ({ page }) => {
        await openSearch(page);
        for (const phrase of ['moon', 'xqzv', 'mars', 'moon']) await search(page, phrase);
        await expect
            .poll(async () => (await stored(page)).map(e => [e.phrase, e.useCount]))
            .toEqual([
                ['moon', 2],
                ['mars', 1],
            ]);
    });

    test('SC-002, FR-008, FR-013: "land moo" finds "moon landing" first, with the typed parts marked', async ({
        page,
    }) => {
        await openSearch(page, SEEDED);
        await field(page).fill('land moo');
        await expect(suggestions(page)).toHaveText(['moon landing']);
        await expect(suggestions(page).first().locator('mark')).toHaveText(['moo', 'land']);
    });

    test('FR-011: an empty focused field offers the recent phrases, most recent first', async ({ page }) => {
        await openSearch(page, SEEDED);
        await expect(field(page)).toBeFocused();
        await expect(suggestions(page)).toHaveText(['mars rover', 'moon landing', 'moon']);
    });

    test('SC-004: a reload keeps every remembered phrase and its order', async ({ page }) => {
        await openSearch(page, SEEDED);
        await search(page, 'mars');
        await expect.poll(async () => (await stored(page)).map(e => e.phrase)).toContain('mars');
        await page.reload();
        await expect(field(page)).toBeFocused();
        await expect(suggestions(page)).toHaveText(['mars', 'mars rover', 'moon landing', 'moon']);
    });

    test('SC-005: search, pick, remove and reload never leave two entries with the same phrase', async ({ page }) => {
        await openSearch(page, SEEDED);
        await search(page, 'moon');
        await field(page).fill('');
        await suggestions(page)
            .filter({ hasText: /^moon$/ })
            .click();
        await expect(results(page)).toBeVisible();
        await field(page).fill('');
        await suggestions(page)
            .filter({ hasText: 'mars rover' })
            .getByTitle(/remove/i)
            .click();
        await expect(suggestions(page)).toHaveText(['moon', 'moon landing']);
        await expect.poll(async () => (await stored(page)).map(e => e.phrase)).toEqual(['moon', 'moon landing']);
        await page.reload();
        await expect(suggestions(page)).toHaveText(['moon', 'moon landing']);
        const phrases = (await stored(page)).map(e => e.phrase);
        expect(new Set(phrases).size).toBe(phrases.length);
    });

    test('SC-006, FR-014: picking a suggestion searches at once, without the typing pause', async ({ page }) => {
        await openSearch(page, SEEDED);
        await expect(suggestions(page).filter({ hasText: 'mars rover' })).toBeVisible();
        // Measured inside the page: from the click to the moment the browser starts the request.
        // The typing pause would add 300 ms; a pick must add none.
        const clickToRequestMs = await page.evaluate(
            () =>
                new Promise<number>(resolve => {
                    const option = Array.from(document.querySelectorAll<HTMLElement>('mat-option')).find(o =>
                        o.textContent?.includes('mars rover'),
                    );
                    if (!option) throw new Error('no "mars rover" option');
                    const started = performance.now();
                    new PerformanceObserver(list => {
                        for (const e of list.getEntries())
                            if (e.name.includes('q=mars')) resolve(e.startTime - started);
                    }).observe({ type: 'resource' });
                    setTimeout(() => resolve(-1), 2_000);
                    option.click();
                }),
        );
        expect(clickToRequestMs).toBeGreaterThanOrEqual(0);
        expect(clickToRequestMs).toBeLessThan(100);
        await expect(field(page)).toHaveValue('mars rover');
        await expect(results(page).getByRole('option')).toHaveCount(5);
    });

    test('FR-017: a phrase typed while suggestions are open still searches after the pause, once', async ({ page }) => {
        const nasa = await openSearch(page, SEEDED);
        await expect(suggestions(page)).toHaveCount(3);
        await field(page).pressSequentially('moon', { delay: 100 });
        await expect(suggestions(page)).toHaveText(['moon landing']);
        await expect(page.getByText('moon image 0')).toBeVisible();
        expect(nasa.requests).toEqual([{ phrase: 'moon', page: 1 }]);
    });

    test('QA BUG-1 (FR-019): at 360 px a long phrase is cut, and its remove control stays inside the panel and works', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 360, height: 740 });
        const long = entry('apollo 11 lunar module eagle descent over the sea of tranquility', T0 + 5_000);
        await openSearch(page, [...SEEDED, long]);
        const option = suggestions(page).filter({ hasText: 'apollo 11' });
        const remove = option.getByTitle(/remove/i);
        await expect(remove).toBeVisible();

        const panelBox = await panel(page).boundingBox();
        const removeBox = await remove.boundingBox();
        if (!panelBox || !removeBox) throw new Error('panel or remove control not laid out');
        expect(removeBox.x + removeBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);

        await remove.click();
        await expect(suggestions(page)).toHaveText(['mars rover', 'moon landing', 'moon']);
    });

    test('QA BUG-2 (FR-015, FR-016): after the remove control is clicked, the field keeps the focus and the arrows still move the highlight', async ({
        page,
    }) => {
        await openSearch(page, SEEDED);
        await field(page).fill('mo');
        await expect(suggestions(page)).toHaveText(['moon', 'moon landing']);
        await suggestions(page)
            .filter({ hasText: 'moon landing' })
            .getByTitle(/remove/i)
            .click();
        await expect(suggestions(page)).toHaveText(['moon']);
        await expect(field(page)).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(field(page)).toHaveAttribute('aria-activedescendant', /.+/);
    });

    test('QA BUG-3 (Edge Cases): a remembered phrase that now finds nothing is kept with a match count of zero', async ({
        page,
    }) => {
        await openSearch(page, [entry('zzqx frumble', T0, 2)]);
        await search(page, 'zzqx frumble');
        await expect
            .poll(async () => (await stored(page)).map(e => [e.phrase, e.useCount, e.lastMatchCount]))
            .toEqual([['zzqx frumble', 2, 0]]);
    });

    test('FR-014 (changed 2026-12-03): choosing a phrase that now finds nothing counts as a use; typing it does not', async ({
        page,
    }) => {
        await openSearch(page, [entry('zzqx frumble', T0, 2)]);
        await suggestions(page).filter({ hasText: 'zzqx frumble' }).click();
        await expect(page.getByText('No results for “zzqx frumble”')).toBeVisible();
        await expect
            .poll(async () => (await stored(page)).map(e => [e.phrase, e.useCount, e.lastMatchCount]))
            .toEqual([['zzqx frumble', 3, 0]]);
    });

    test('QA re-test BUG-1 (FR-021): a remove followed at once by a reload stays removed', async ({ page }) => {
        await openSearch(page, SEEDED);
        await expect(suggestions(page)).toHaveCount(3);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Shift+Delete');
        await page.reload();
        await expect(field(page)).toBeFocused();
        await expect(suggestions(page)).toHaveText(['moon landing', 'moon']);
    });

    test('QA re-test BUG-1 (FR-021): "clear history" followed at once by a reload stays cleared', async ({ page }) => {
        await openSearch(page, SEEDED);
        await clearButton(page).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click();
        await page.reload();
        await expect(field(page)).toBeFocused();
        await expect(clearButton(page)).toBeHidden();
        expect(await stored(page)).toEqual([]);
    });

    test("FR-025 (added 2026-12-03): two tabs see each other's changes and never drop them", async ({ page }) => {
        const other = await page.context().newPage();
        await openSearch(page, SEEDED);
        await openSearch(other, SEEDED);

        // Tab A forgets a phrase; tab B shows it gone without a reload.
        await suggestions(page)
            .filter({ hasText: 'mars rover' })
            .getByTitle(/remove/i)
            .click();
        await expect(suggestions(page)).toHaveText(['moon landing', 'moon']);
        // Tab B opened with its suggestions showing; they never change under the user's eyes (sync FR-010,
        // plan «Applying remote records») and follow once the panel closes.
        await expect.poll(async () => (await stored(page)).map(e => e.phrase).sort()).toEqual(['moon', 'moon landing']);
        await expect(suggestions(other)).toHaveText(['mars rover', 'moon landing', 'moon']);
        await field(other).press('Escape');
        await field(other).click();
        await expect(suggestions(other)).toHaveText(['moon landing', 'moon']);

        // Tab B remembers a new phrase; tab A sees it, and A's next search keeps it.
        await search(other, 'mars');
        await expect
            .poll(async () => (await stored(other)).map(e => e.phrase).sort())
            .toEqual(['mars', 'moon', 'moon landing']);
        await field(page).press('Escape');
        await field(page).fill('');
        await field(page).click();
        await expect(suggestions(page)).toHaveText(['mars', 'moon landing', 'moon']);
        await search(page, 'moon');
        await expect
            .poll(async () => (await stored(page)).map(e => e.phrase).sort())
            .toEqual(['mars', 'moon', 'moon landing']);
        await other.close();
    });

    test('FR-019: removing a suggestion forgets it and starts no search', async ({ page }) => {
        const nasa = await openSearch(page, SEEDED);
        await suggestions(page)
            .filter({ hasText: 'moon landing' })
            .getByTitle("Remove 'moon landing' from history")
            .click();
        await expect(suggestions(page)).toHaveText(['mars rover', 'moon']);
        await expect(field(page)).toHaveValue('');
        expect(nasa.requests).toHaveLength(0);
    });

    test('SC-007, FR-015, FR-020: type, pick, remove and clear with the keyboard alone, with no serious accessibility violation', async ({
        page,
    }) => {
        await openSearch(page, SEEDED);
        await expect(field(page)).toBeFocused();
        await expect(suggestions(page)).toHaveCount(3);

        const withPanelOpen = await new AxeBuilder({ page }).analyze();
        const serious = withPanelOpen.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
        expect(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);

        await page.keyboard.press('ArrowDown');
        await expect(field(page)).toHaveAttribute('aria-activedescendant', /.+/);
        await page.keyboard.press('Enter');
        await expect(field(page)).toHaveValue('mars rover');
        await expect(results(page).getByRole('option')).toHaveCount(5);
        await expect(panel(page)).toBeHidden();

        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.press('Backspace');
        await expect(suggestions(page)).toHaveText(['mars rover', 'moon landing', 'moon']);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Shift+Delete');
        await expect(suggestions(page)).toHaveText(['moon landing', 'moon']);

        await page.keyboard.press('Tab');
        await expect(clearButton(page)).toBeFocused();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        // FR-020 (changed 2026-12-03): the dialog starts on Cancel; Tab reaches Clear.
        await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(dialog.getByRole('button', { name: 'Clear' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(dialog).toBeHidden();
        await expect(clearButton(page)).toBeHidden();
        await expect(field(page)).toBeFocused();
        await expect.poll(() => stored(page)).toEqual([]);
    });

    test('FR-020 (changed 2026-12-03): Enter right after "Clear history" keeps the history, and focus goes back to the button', async ({
        page,
    }) => {
        await openSearch(page, SEEDED);
        await clearButton(page).focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(dialog).toBeHidden();
        await expect(clearButton(page)).toBeFocused();
        expect((await stored(page)).map(e => e.phrase)).toEqual(SEEDED.map(e => e.phrase));
    });

    test('FR-020 (changed 2026-12-03): after clearing with the pointer, the focus is back in the search field', async ({
        page,
    }) => {
        await openSearch(page, SEEDED);
        await clearButton(page).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Clear' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(field(page)).toBeFocused();
    });

    test('FR-020: cancelling the confirmation keeps the history', async ({ page }) => {
        await openSearch(page, SEEDED);
        await clearButton(page).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
        await expect(clearButton(page)).toBeVisible();
        await field(page).focus();
        await expect(suggestions(page)).toHaveCount(3);
    });

    test('perf (owner 2026-12-05): the dialog code loads while the page is idle, so the first dialog asks for no code — offline too', async ({
        page,
        context,
    }) => {
        // The prefetch asks for the script that holds the dialog's code. Which file that is depends on the dev
        // server: its own dependency file when dependencies are prebundled, a lazy chunk when they are not
        // (on CI, where the Angular CLI turns its disk cache off) — so the script is found by its content.
        const prefetched = page.waitForResponse(
            async response =>
                response.request().resourceType() === 'script' &&
                (await response.text()).includes('mat-mdc-dialog-container'),
        );
        await openSearch(page, SEEDED);
        await prefetched;
        await page.waitForLoadState('networkidle');

        const code: string[] = [];
        page.on('request', request => {
            if (request.resourceType() === 'script') code.push(request.url());
        });
        await context.setOffline(true);
        await clearButton(page).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expect(page.getByRole('dialog').getByRole('button', { name: 'Cancel' })).toBeFocused();
        expect(code).toEqual([]);

        await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
        await expect(page.getByRole('dialog')).toBeHidden();
        await context.setOffline(false);
    });

    test('FR-016, FR-024: Escape closes the suggestions and Arrow Down then reaches the results', async ({ page }) => {
        await openSearch(page, SEEDED);
        await search(page, 'moon');
        // "moon" itself is excluded (FR-012); "moon landing" still matches.
        await expect(suggestions(page)).toHaveText(['moon landing']);
        await page.keyboard.press('Escape');
        await expect(panel(page)).toBeHidden();
        await expect(field(page)).toHaveValue('moon');
        await expect(results(page)).toBeVisible();
        await page.keyboard.press('ArrowDown');
        await expect(results(page)).toBeFocused();
        await expect(panel(page)).toBeHidden();
    });
});
