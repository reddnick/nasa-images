import { mockNasa } from '../fixtures/nasa';
import { expect, Locator, Page, test } from '../fixtures/test';

import { holdMain } from './app-scripts';

const EMAIL = 'ann@example.com';

interface Moment {
    readonly account: string | null;
    readonly hasSync: boolean;
}

/** Every state the header passes through from the first paint: the account button's name, and sync's presence. */
async function recordHeader(page: Page): Promise<() => Promise<Moment[]>> {
    await page.addInitScript(() => {
        const trail: { account: string | null; hasSync: boolean }[] = [];
        Object.assign(window, { headerTrail: trail });
        const record = (): void => {
            const account = document.querySelector('app-account-menu button')?.getAttribute('aria-label') ?? null;
            const hasSync = document.querySelector('app-sync-indicator button') !== null;
            const last = trail[trail.length - 1];
            if (!last || last.account !== account || last.hasSync !== hasSync) trail.push({ account, hasSync });
        };
        new MutationObserver(record).observe(document, { subtree: true, childList: true, attributes: true });
    });
    return () => page.evaluate(() => (window as unknown as { headerTrail: Moment[] }).headerTrail);
}

const boxes = (page: Page): Promise<unknown[]> =>
    Promise.all(
        [
            page.getByRole('link', { name: 'NASA Image Search' }),
            page.getByRole('combobox', { name: 'Search phrase' }),
            page.getByText('Search the NASA image library'),
        ].map((locator: Locator) => locator.boundingBox()),
    );

test.describe('platform/prerender: personal state only once known (User Story 3)', () => {
    test('FR-014, FR-016, SC-007: signed in — "Checking sign-in", then the email, never the sign-in offer', async ({
        page,
        account,
    }) => {
        account.addAccount(EMAIL, 'correct horse battery');
        account.signIn(EMAIL);
        await mockNasa(page, {});
        const trail = await recordHeader(page);
        await page.goto('/search');

        await expect(page.getByRole('button', { name: `Account: signed in as ${EMAIL}` })).toBeVisible();
        const moments = await trail();
        const names = moments.map(moment => moment.account).filter(name => name !== null);
        expect(names[0]).toBe('Account: checking sign-in');
        expect(names.at(-1)).toBe(`Account: signed in as ${EMAIL}`);
        expect(names.filter(name => !/checking sign-in|signed in as/.test(name))).toEqual([]);
    });

    test('FR-015, sync FR-020: the sync state appears only once the sign-in state is known', async ({
        page,
        account,
    }) => {
        account.addAccount(EMAIL, 'correct horse battery');
        account.signIn(EMAIL);
        account.delay(500);
        await mockNasa(page, {});
        const trail = await recordHeader(page);
        await page.goto('/search');

        await expect(page.getByRole('button', { name: /^Sync:/ })).toBeVisible();
        const moments = await trail();
        expect(moments.filter(moment => moment.hasSync && moment.account === 'Account: checking sign-in')).toEqual([]);
    });

    test('FR-014: signed out — "Checking sign-in", then the sign-in offer, never an email', async ({ page }) => {
        await mockNasa(page, {});
        const trail = await recordHeader(page);
        await page.goto('/search');

        await expect(page.getByRole('button', { name: 'Account: not signed in' })).toBeVisible();
        const names = (await trail()).map(moment => moment.account).filter(name => name !== null);
        expect(names).toEqual(['Account: checking sign-in', 'Account: not signed in']);
    });

    test('FR-009: nothing outside the account area moves while the session becomes known', async ({
        page,
        account,
    }) => {
        account.addAccount(EMAIL, 'correct horse battery');
        account.signIn(EMAIL);
        await mockNasa(page, {});
        const held = await holdMain(page);
        await page.goto('/search', { waitUntil: 'commit' });
        await expect(page.getByRole('button', { name: 'Account: checking sign-in' })).toBeVisible();
        const before = await boxes(page);

        held.release();

        await expect(page.getByRole('button', { name: `Account: signed in as ${EMAIL}` })).toBeVisible();
        await expect(page.getByRole('button', { name: /^Sync:/ })).toBeVisible();
        expect(await boxes(page)).toEqual(before);
    });
});
