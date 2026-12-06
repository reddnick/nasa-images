import { AccountMock } from '../fixtures/account';
import { mockNasa } from '../fixtures/nasa';
import { expect, Page, test } from '../fixtures/test';

import { APP_READY, holdMain } from './app-scripts';

const EMAIL = 'a.rather.long.email.address.for.testing@example-domain.com';

type Box = { x: number; y: number; width: number; height: number } | null;

/** The account area: the header's group that holds the sync state and the account button. */
const accountArea = (page: Page): Promise<Box> => page.locator('app-account-menu').locator('xpath=..').boundingBox();

const STATES: readonly {
    readonly name: string;
    readonly arrange: (account: AccountMock) => void;
    readonly shown: RegExp;
}[] = [
    { name: 'signed out', arrange: () => undefined, shown: /^Account: not signed in$/ },
    { name: 'unavailable', arrange: account => account.failAll(503), shown: /^Account: unavailable$/ },
    {
        name: 'signed in, with the sync state',
        arrange: account => {
            account.addAccount(EMAIL, 'correct horse battery');
            account.signIn(EMAIL);
        },
        shown: /^Account: signed in as /,
    },
];

/**
 * QA 2026-12-06 BUG 3 (FR-009, FR-014, User Story 2 scenario 1): the account area keeps one box from the
 * first paint ("checking") through every state the session can end in — a long email is cut inside it,
 * and its full value stays in the button's accessible name.
 */
test.describe('platform/prerender: the account area keeps its box', () => {
    for (const width of [1280, 360]) {
        for (const state of STATES) {
            test(`QA BUG 3: at ${width} px, "checking" and "${state.name}" have the same box`, async ({
                page,
                account,
            }) => {
                await page.setViewportSize({ width, height: 800 });
                state.arrange(account);
                await mockNasa(page, {});
                const held = await holdMain(page);
                await page.goto('/search', { waitUntil: 'commit' });
                await expect(page.getByRole('button', { name: 'Account: checking sign-in' })).toBeVisible();
                const checking = await accountArea(page);

                held.release();
                await expect(page.locator(APP_READY)).toHaveCount(1);
                await expect(page.getByRole('button', { name: state.shown })).toBeVisible();
                if (state.name.startsWith('signed in')) {
                    await expect(page.getByRole('button', { name: /^Sync:/ })).toBeVisible();
                    await expect(page.getByRole('button', { name: `Account: signed in as ${EMAIL}` })).toBeVisible();
                }

                expect(await accountArea(page)).toEqual(checking);
                expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            });
        }
    }
});
