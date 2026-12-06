import { mockNasa } from '../fixtures/nasa';
import { expect, Locator, Page, test } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

import { completeOneVisit, mainOfBuild, mainOfPage, serveBuild, setOnline } from './pwa';

const HISTORY = {
    version: 1,
    entries: [{ phrase: 'moon landing', firstUsedAt: 1, lastUsedAt: 2, useCount: 1, openCount: 0, lastMatchCount: 3 }],
};
const notice = (page: Page): Locator => page.getByRole('status').filter({ hasText: 'New version available.' });

/** A tab of the app on build A, with a history to keep. */
async function openTab(page: Page): Promise<void> {
    await page.addInitScript(history => {
        if (localStorage.getItem('nasa-search.history.v1') === null) {
            localStorage.setItem('nasa-search.history.v1', JSON.stringify(history));
        }
    }, HISTORY);
    await page.goto('/');
    await expect(page.locator(APP_READY)).toHaveCount(1);
    // The field starts focused and, with a history, suggesting (query-history US2-7) — an open list holds
    // a switch back (FR-015). Close it, as a user who moved on would.
    await closeSuggestions(page);
}

async function closeSuggestions(page: Page): Promise<void> {
    const suggestions = page.getByRole('listbox', { name: /suggestions/i });
    await expect(suggestions).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(suggestions).toBeHidden();
}

/**
 * platform/pwa User Story 3 (FR-013–FR-016, SC-006) with builds A and B, in Chromium (T680): B is
 * released while tabs of A are open; a reload makes the worker and the app check (FR-013).
 */
test.describe('platform/pwa: a new version arrives without breaking work', () => {
    test.beforeEach(async ({ page, context, browserName }) => {
        test.skip(
            browserName !== 'chromium',
            'Chromium only: its routes alone reach the worker (T680); the rest is the manual matrix (T698)',
        );
        await serveBuild(page, 'a');
        await mockNasa(context, { moon: { total: 3 } });
    });

    test.afterEach(async ({ page }) => serveBuild(page, 'a'));

    test('User Story 3 scenarios 1, 3, 4: the notice appears; Reload applies B in every tab; history kept', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const other = await context.newPage();
        await openTab(other);
        expect(await mainOfPage(page)).toBe(mainOfBuild('a'));

        await serveBuild(page, 'b');
        await page.reload();
        await expect(notice(page)).toBeVisible({ timeout: 20_000 });
        await expect(notice(other)).toBeVisible();

        await notice(page).getByRole('button', { name: 'Reload' }).click();
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));
        await expect.poll(() => mainOfPage(other), { timeout: 20_000 }).toBe(mainOfBuild('b'));
        await expect(notice(page)).toBeHidden();
        expect(await other.evaluate(() => localStorage.getItem('nasa-search.history.v1'))).toContain('moon landing');
    });

    test('FR-015, User Story 3 scenario 2: a tab with its suggestion list open waits, then switches once it closes', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const busy = await context.newPage();
        await openTab(busy);
        await busy.getByRole('combobox', { name: 'Search phrase' }).fill('m');
        await expect(busy.getByRole('listbox', { name: /suggestions/i })).toBeVisible();

        await serveBuild(page, 'b');
        await page.reload();
        await notice(page).getByRole('button', { name: 'Reload' }).click({ timeout: 20_000 });
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));

        await expect(busy.getByRole('status').filter({ hasText: 'Updating when you finish…' })).toBeVisible();
        expect(await mainOfPage(busy)).toBe(mainOfBuild('a'));
        await busy.keyboard.press('Escape');
        await expect.poll(() => mainOfPage(busy), { timeout: 20_000 }).toBe(mainOfBuild('b'));
    });

    test('FR-014, User Story 3 scenario 6: a dismissed notice goes in every tab, and the next start runs B with no notice', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const other = await context.newPage();
        await openTab(other);
        await serveBuild(page, 'b');
        await page.reload();
        await expect(notice(page)).toBeVisible({ timeout: 20_000 });

        await notice(page).getByRole('button', { name: 'Dismiss' }).click();
        await expect(notice(page)).toBeHidden();
        await expect(notice(other)).toBeHidden();

        await other.close();
        await page.close();
        const next = await context.newPage();
        await next.goto('/');
        await expect(next.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(next)).toBe(mainOfBuild('b'));
        await next.waitForTimeout(2_000);
        await expect(notice(next)).toBeHidden();
    });

    test('FR-014, FR-016: a new tab opened next to an old one starts on B, and the old tab follows it', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        await serveBuild(page, 'b');
        await page.reload();
        await expect(notice(page)).toBeVisible({ timeout: 20_000 });
        // FR-015 (changed 2026-12-06): the list the start-up focus opened is untouched — it holds nothing back.
        await expect(page.getByRole('listbox', { name: /suggestions/i })).toBeVisible();

        const fresh = await context.newPage();
        await fresh.goto('/');
        await expect(fresh.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(fresh)).toBe(mainOfBuild('b'));
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));
    });

    test('FR-013, User Story 3 scenario 5: offline, the version on the device starts; its failed check shows nothing', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        await serveBuild(page, 'b');
        await setOnline(context, false);
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        expect(await mainOfPage(page)).toBe(mainOfBuild('a'));
        await page.waitForTimeout(2_000);
        await expect(notice(page)).toBeHidden();
        await setOnline(context, true);
    });

    test('QA 2026-12-06 SPEC-GAP, FR-015 (changed 2026-12-06): a tab with the viewer open waits until it closes, then switches', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const busy = await context.newPage();
        await openTab(busy);
        await busy.getByRole('combobox', { name: 'Search phrase' }).fill('moon');
        await expect(busy.locator('#result-moon-0')).toBeVisible();
        await closeSuggestions(busy);
        await busy.locator('#result-moon-0').click();
        const viewer = busy.getByRole('dialog', { name: /moon image 0$/i });
        await expect(viewer).toBeVisible();

        await serveBuild(page, 'b');
        await page.reload();
        await notice(page).getByRole('button', { name: 'Reload' }).click({ timeout: 20_000 });
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));

        // Under the viewer's layer, the notice says the switch waits (owner: "Waits until the viewer is closed").
        await expect(busy.getByText('Updating when you finish…').filter({ visible: true })).toBeVisible();
        await busy.waitForTimeout(1_000);
        expect(await mainOfPage(busy)).toBe(mainOfBuild('a'));
        await busy.keyboard.press('Escape');
        await expect(viewer).toBeHidden();
        await expect.poll(() => mainOfPage(busy), { timeout: 20_000 }).toBe(mainOfBuild('b'));
    });

    test('QA 2026-12-06 BUG 3: a release withdrawn before Reload takes its notice with it; the tab stays on the version the server serves', async ({
        page,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        await serveBuild(page, 'b');
        await page.reload();
        await expect(notice(page)).toBeVisible({ timeout: 20_000 });

        // A is published again before anyone clicks Reload; the app's hourly check, asked for now.
        await serveBuild(page, 'a');
        await page.evaluate(() =>
            navigator.serviceWorker.controller?.postMessage({ action: 'CHECK_FOR_UPDATES', nonce: 1 }),
        );
        await expect(notice(page)).toBeHidden({ timeout: 20_000 });
        expect(await mainOfPage(page)).toBe(mainOfBuild('a'));
    });

    test('QA 2026-12-06 BUG 3: a newer build recorded on the device that no tab runs never makes a tab reload itself in a loop', async ({
        page,
    }) => {
        await completeOneVisit(page);
        // What a withdrawn release leaves behind: the device once ran a build newer than the one served now.
        await page.evaluate(() =>
            localStorage.setItem(
                'nasa-search.app.newest-build',
                JSON.stringify({ id: 'withdrawn', builtAt: '2999-01-01T00:00:00.000Z' }),
            ),
        );
        // Document loads, not history changes: the router's own URL updates are not reloads.
        let navigations = 0;
        page.on('request', request => {
            if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++;
        });
        await page.reload();
        await page.waitForTimeout(3_000);
        // At most one reload of its own — the worker gives the same build back — and then never again.
        expect(navigations).toBeLessThanOrEqual(2);
        await expect(page.locator(APP_READY)).toHaveCount(1);
        const settled = navigations;
        await page.reload();
        await page.waitForTimeout(2_000);
        expect(navigations).toBe(settled + 1);
    });

    test('QA 2026-12-06 BUG 2, SC-006: a polygon finished in a tab that waits for the new version is stored, then the tab switches', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await closeSuggestions(page);
        const busy = await context.newPage();
        await openTab(busy);
        await busy.getByRole('combobox', { name: 'Search phrase' }).fill('moon');
        await expect(busy.locator('#result-moon-0')).toBeVisible();
        await closeSuggestions(busy);
        await busy.locator('#result-moon-0').click();
        const viewer = busy.getByRole('dialog', { name: /moon image 0$/i });
        await expect(viewer).toBeVisible();
        await expect(busy.locator('mat-dialog-container')).not.toHaveClass(/mdc-dialog--opening/);
        const surface = viewer.getByRole('application', { name: /polygon editor/i });
        await expect(viewer.getByRole('status')).toBeHidden();
        const box = await surface.boundingBox();
        if (!box) throw new Error('the editor is not laid out');
        const at = (x: number, y: number): Promise<void> =>
            busy.mouse.click(box.x + x * box.width, box.y + y * box.height);
        // Two points of a polygon before the new version is applied elsewhere.
        await at(0.2, 0.2);
        await at(0.6, 0.2);

        await serveBuild(page, 'b');
        await page.reload();
        await notice(page).getByRole('button', { name: 'Reload' }).click({ timeout: 20_000 });
        await expect.poll(() => mainOfPage(page), { timeout: 20_000 }).toBe(mainOfBuild('b'));
        await expect(busy.getByText('Updating when you finish…').filter({ visible: true })).toBeVisible();

        // The third point closes the polygon while the tab waits: it is stored all the same.
        await at(0.4, 0.6);
        await busy.keyboard.press('Enter');
        const stored = (): Promise<string> =>
            busy.evaluate(() => localStorage.getItem('nasa-search.annotations.v1') ?? '');
        await expect
            .poll(async () => (JSON.parse((await stored()) || '{}') as { polygons?: unknown[] }).polygons?.length ?? 0)
            .toBe(1);

        await busy.keyboard.press('Escape');
        await expect(viewer).toBeHidden();
        await expect.poll(() => mainOfPage(busy), { timeout: 20_000 }).toBe(mainOfBuild('b'));
        const after = (await busy.evaluate(() => localStorage.getItem('nasa-search.annotations.v1') ?? '{}')) || '{}';
        expect((JSON.parse(after) as { polygons?: unknown[] }).polygons).toHaveLength(1);
    });

    test('QA 2026-12-06 re-test BUG 2, FR-014: the notice never moves the search field — a click on the field focuses it, with the suggestions open', async ({
        page,
        context,
    }) => {
        await openTab(page);
        await completeOneVisit(page);
        await serveBuild(page, 'b');
        await page.goto('/');
        await expect(page.locator(APP_READY)).toHaveCount(1);
        const field = page.getByRole('combobox', { name: 'Search phrase' });
        // The start-up focus opens the history's suggestions by themselves (query-history US2-7).
        await expect(page.getByRole('listbox', { name: /suggestions/i })).toBeVisible();
        const before = await field.boundingBox();

        await expect(notice(page)).toBeVisible({ timeout: 20_000 });
        expect(await field.boundingBox()).toEqual(before);
        const onTop = await field.evaluate(input => {
            const box = input.getBoundingClientRect();
            const top = document.elementFromPoint(box.left + 80, box.top + box.height / 2);
            return top === input || input.contains(top);
        });
        expect(onTop).toBe(true);

        const searched: string[] = [];
        context.on('request', request => {
            if (request.url().includes('images-api.nasa.gov/search')) searched.push(request.url());
        });
        await field.click({ position: { x: 80, y: 10 } });
        await page.waitForTimeout(1_000);
        await expect(field).toHaveValue('');
        expect(searched).toEqual([]);
    });

    for (const width of [1280, 360]) {
        test(`QA 2026-12-06 re-test 2 BUG 1, FR-018: with the notice up, the footer's version text can still be scrolled into view and read (${width} px)`, async ({
            page,
        }) => {
            await page.setViewportSize({ width, height: 800 });
            await openTab(page);
            await completeOneVisit(page);
            await serveBuild(page, 'b');
            await page.goto('/');
            await expect(page.locator(APP_READY)).toHaveCount(1);
            await expect(notice(page)).toBeVisible({ timeout: 20_000 });
            await page.keyboard.press('Escape');

            const version = page.locator('footer').getByText(/Version /);
            await expect(version).toBeVisible();
            // Scrolled to the end of the page, as a reader does, and into view, as focus and QA's s39 do.
            const isOnTopAfter = (how: 'page-end' | 'into-view'): Promise<boolean> =>
                version.evaluate((element, scroll) => {
                    if (scroll === 'page-end') window.scrollTo(0, document.documentElement.scrollHeight);
                    else element.scrollIntoView({ block: 'end' });
                    const box = element.getBoundingClientRect();
                    const top = document.elementFromPoint(box.left + 10, box.top + box.height / 2);
                    return top === element || element.contains(top);
                }, how);
            // The bar's height is measured once it is laid out (a frame): asked until then.
            await expect.poll(() => isOnTopAfter('page-end')).toBe(true);
            await expect.poll(() => isOnTopAfter('into-view')).toBe(true);
        });
    }
});
