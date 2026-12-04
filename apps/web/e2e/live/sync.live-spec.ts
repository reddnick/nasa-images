import { BrowserContext, expect, Locator, Page, test } from '@playwright/test';

const EMAIL = `sync-live-${Date.now()}@example.com`;
const PASSWORD = 'a long sync secret';
const HISTORY_KEY = 'nasa-search.history.v1';

const accountButton = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: /^Account:/ });
const indicator = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: /^Sync:/ });

function storedPhrases(page: Page): Promise<string[]> {
    return page.evaluate((key: string) => {
        const raw = localStorage.getItem(key);
        const entries = raw ? (JSON.parse(raw) as { entries: { phrase: string }[] }).entries : [];
        return entries.map(entry => entry.phrase).sort();
    }, HISTORY_KEY);
}

/** A device whose history holds `phrases`, made without an account. */
async function deviceWith(context: BrowserContext, phrases: readonly string[]): Promise<Page> {
    const entries = phrases.map((phrase, index) => ({
        phrase,
        firstUsedAt: 1_700_000_000_000 + index,
        lastUsedAt: 1_700_000_000_000 + index,
        useCount: 1,
        openCount: 0,
        lastMatchCount: 3,
    }));
    if (entries.length > 0) {
        await context.addInitScript(
            ({ key, value }) => {
                if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
            },
            { key: HISTORY_KEY, value: { version: 1, entries } },
        );
    }
    return context.newPage();
}

test('sync User Story 1, User Story 3, SC-010: two devices of one account against the real API', async ({
    browser,
    baseURL,
}) => {
    test.setTimeout(180_000);

    // Device A: phrases made without an account join the new account at sign-up (FR-005, FR-007).
    const first = await browser.newContext({ baseURL });
    const a = await deviceWith(first, ['moon', 'mars rover']);
    await a.goto('/account/sign-up');
    await a.getByLabel('Email').fill(EMAIL);
    await a.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await a.getByRole('button', { name: 'Create account' }).click();
    await expect(accountButton(a)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);
    await expect(a.getByText('Added 2 phrases and 0 images to your account.')).toBeVisible();
    await expect(indicator(a)).toHaveAccessibleName('Sync: Up to date');

    // Device B: an empty browser signs in and receives them (FR-003, FR-009).
    const second = await browser.newContext({ baseURL });
    const b = await deviceWith(second, []);
    await b.goto('/account/sign-in');
    await b.getByLabel('Email').fill(EMAIL);
    await b.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await b.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(accountButton(b)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);
    await expect.poll(() => storedPhrases(b), { timeout: 10_000 }).toEqual(['mars rover', 'moon']);
    await expect(indicator(b)).toHaveAccessibleName('Sync: Up to date');

    // SC-010: signing out of B leaves nothing of the account there.
    await accountButton(b).click();
    await b.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(accountButton(b)).toHaveAccessibleName('Account: not signed in');
    await expect.poll(() => storedPhrases(b)).toEqual([]);

    await first.close();
    await second.close();
});
