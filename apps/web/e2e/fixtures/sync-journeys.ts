import { Browser, BrowserContext, expect, Locator, Page } from '@playwright/test';

import { AccountMock, mockAccount } from './account';
import { mockNasa, NasaMock } from './nasa';
import { mockSync, SyncMock, SyncServer } from './sync-api';

/** What the sync journeys share: one account, its pages, and the device's storage as the app keeps it. */
export const EMAIL = 'ann@example.com';
export const OTHER_EMAIL = 'bob@example.com';
export const PASSWORD = 'a long secret';
export const HISTORY_KEY = 'nasa-search.history.v1';
export const SYNC_KEY = 'nasa-search.sync.v1';

const PHRASES: Record<string, { total: number }> = {
    moon: { total: 20_299 },
    mars: { total: 120 },
    venus: { total: 40 },
    'moon landing': { total: 3 },
    'mars rover': { total: 5 },
};

/** A history entry as the tier 1 storage keeps it. */
export function storedEntry(phrase: string, lastUsedAt: number): object {
    return { phrase, firstUsedAt: lastUsedAt, lastUsedAt, useCount: 1, openCount: 0, lastMatchCount: 3 };
}

/** Opens the search page with the NASA API mocked; `seeded` phrases are this device's own, made without an account. */
export async function openSearch(page: Page, seeded: readonly string[] = []): Promise<NasaMock> {
    const nasa = await mockNasa(page, PHRASES);
    if (seeded.length > 0) {
        const entries = seeded.map((phrase, index) => storedEntry(phrase, 1_700_000_000_000 + index));
        // Runs on every navigation — seeds only a profile that is still empty.
        await page.addInitScript(
            ({ key, value }) => {
                if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
            },
            { key: HISTORY_KEY, value: { version: 1, entries } },
        );
    }
    await page.goto('/search');
    return nasa;
}

export const field = (page: Page): Locator => page.getByRole('combobox', { name: /search phrase/i });
export const suggestions = (page: Page): Locator =>
    page.getByRole('listbox', { name: /suggestions/i }).getByRole('option');
export const indicator = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: /^Sync:/ });
export const accountButton = (page: Page): Locator =>
    page.getByRole('banner').getByRole('button', { name: /^Account:/ });

/** Types the phrase and waits for its own outcome. */
export async function search(page: Page, phrase: string): Promise<void> {
    await field(page).fill(phrase);
    await expect(page.getByText(`${phrase} image 0`)).toBeVisible();
}

/** The phrases the device keeps in its browser profile, sorted. */
export function storedPhrases(page: Page): Promise<string[]> {
    return page.evaluate((key: string) => {
        const raw = localStorage.getItem(key);
        const entries = raw ? (JSON.parse(raw) as { entries: { phrase: string }[] }).entries : [];
        return entries.map(entry => entry.phrase).sort();
    }, HISTORY_KEY);
}

/** Changes waiting on the device (one key each, sync plan «Device storage»). */
export function outboxSize(page: Page): Promise<number> {
    return page.evaluate(
        (prefix: string) => Object.keys(localStorage).filter(key => key.startsWith(prefix)).length,
        `${SYNC_KEY}.outbox.`,
    );
}

/** Everything sync and the two tier 1 features keep in the browser profile. */
export function syncKeys(page: Page): Promise<string[]> {
    return page.evaluate(
        (keys: readonly string[]) =>
            Object.keys(localStorage).filter(key => keys.some(prefix => key.startsWith(prefix))),
        [SYNC_KEY, HISTORY_KEY, 'nasa-search.annotations.v1'],
    );
}

export async function signInWithForm(page: Page, email: string, password = PASSWORD): Promise<void> {
    await page.goto('/account/sign-in');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(accountButton(page)).toHaveAccessibleName(`Account: signed in as ${email}`);
}

export async function signOutFromMenu(page: Page): Promise<void> {
    await accountButton(page).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
}

/** The page comes back to the foreground — one of the moments it pulls (FR-009). */
export async function returnTo(page: Page): Promise<void> {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
}

/** The account exists and this browser context is signed in to it (the cookie of an earlier visit). */
export function signedIn(account: AccountMock, email = EMAIL): void {
    if (!account.hasAccount(email)) account.addAccount(email, PASSWORD);
    account.signIn(email);
}

export interface Device {
    readonly context: BrowserContext;
    readonly page: Page;
    readonly account: AccountMock;
    readonly sync: SyncMock;
}

/** Another device of the same person: its own browser profile and session, the same account server. */
export async function openDevice(
    browser: Browser,
    server: SyncServer,
    baseURL: string | undefined,
    email = EMAIL,
): Promise<Device> {
    const context = await browser.newContext({ baseURL });
    const account = await mockAccount(context);
    const sync = await mockSync(context, account, server);
    signedIn(account, email);
    const page = await context.newPage();
    return { context, page, account, sync };
}
