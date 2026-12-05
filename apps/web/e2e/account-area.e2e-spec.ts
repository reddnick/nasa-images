import { AccountMock } from './fixtures/account';
import { expect, Locator, Page, test } from './fixtures/test';

const EMAIL = 'ann@example.com';
const PASSWORD = 'the right secret';
const HISTORY_KEY = 'nasa-search.history.v1';

const accountButton = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: /^Account:/ });
const section = (page: Page, heading: string): Locator =>
    page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: heading }) });

async function openAccount(page: Page, account: AccountMock): Promise<void> {
    account.addAccount(EMAIL, PASSWORD);
    account.signIn(EMAIL);
    await page.goto('/account');
    await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
}

test.describe('accounts: the account page', () => {
    test('FR-009, FR-023: shows the email it is signed in with and links to the policy', async ({ page, account }) => {
        await openAccount(page, account);
        await expect(page.getByText(`Signed in as ${EMAIL}`)).toBeVisible();
        await expect(page.getByRole('link', { name: 'Privacy policy' }).first()).toHaveAttribute('href', '/privacy');
    });

    test('FR-013: "sign out of all other devices" keeps this device signed in', async ({ page, account }) => {
        await openAccount(page, account);
        await page.getByRole('button', { name: 'Sign out of all other devices' }).click();
        await expect(section(page, 'Other devices').getByRole('status')).toHaveText(
            'Every other device is signed out.',
        );
        expect(account.otherDevicesSignedOut).toBe(1);
        await expect(accountButton(page)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);
    });

    test('FR-015: a wrong current password changes nothing; the right one changes it', async ({ page, account }) => {
        await openAccount(page, account);
        const change = section(page, 'Change password');
        await change.getByLabel('Current password').fill('a wrong secret');
        await change.getByLabel('New password').fill('a brand new secret');
        await change.getByRole('button', { name: 'Change password' }).click();
        await expect(change.getByRole('alert')).toHaveText('This password is not correct.');
        await expect(change.getByLabel('Current password')).toHaveValue('');

        await change.getByLabel('Current password').fill(PASSWORD);
        await change.getByRole('button', { name: 'Change password' }).click();
        await expect(change.getByRole('status')).toContainText('Password changed.');
        await expect(change.getByLabel('New password')).toHaveValue('');
        await expect(accountButton(page)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);
    });

    test('FR-016: deleting with the password signs this device out and frees the email', async ({ page, account }) => {
        await openAccount(page, account);
        await page.getByRole('button', { name: 'Delete account' }).click();
        await page.getByLabel('Your password').fill(PASSWORD);
        await page.getByRole('button', { name: 'Delete the account and its synced data' }).click();
        await expect(page).toHaveURL(/\/search$/);
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        await expect(page.getByText('Your account is deleted.')).toBeVisible();
        expect(account.hasAccount(EMAIL)).toBe(false);
    });

    test('FR-017: "forgot your password?" deletes by typing the account\'s email; a mismatch deletes nothing', async ({
        page,
        account,
    }) => {
        await openAccount(page, account);
        await page.getByRole('button', { name: 'Delete account' }).click();
        await page.getByRole('button', { name: 'Forgot your password?' }).click();
        await expect(section(page, 'Delete account').getByText(EMAIL, { exact: true })).toBeVisible();

        await page.getByLabel('Email of this account').fill('bob@example.com');
        await page.getByRole('button', { name: 'Delete the account and its synced data' }).click();
        await expect(page.getByText('This is not the email of this account.')).toBeVisible();
        expect(account.hasAccount(EMAIL)).toBe(true);

        await page.getByLabel('Email of this account').fill('Ann@Example.com');
        await page.getByRole('button', { name: 'Delete the account and its synced data' }).click();
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        expect(account.hasAccount(EMAIL)).toBe(false);
    });

    test('sync FR-017 (changed 2026-12-04): a session that expires in use asks to sign in again; the device data is kept, hidden', async ({
        page,
        account,
    }) => {
        const moon = { phrase: 'moon', firstUsedAt: 1, lastUsedAt: 1, useCount: 1, openCount: 0, lastMatchCount: 3 };
        const history = { version: 1, entries: [moon] };
        await page.addInitScript(
            ({ key, value }) => {
                if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
            },
            { key: HISTORY_KEY, value: JSON.stringify(history) },
        );
        await openAccount(page, account);
        // The device's phrase has joined the account (FR-005): from now on it is the account's copy.
        await expect
            .poll(() => page.evaluate(() => localStorage.getItem('nasa-search.sync.v1') ?? ''))
            .toContain('"owner":"');
        account.loseSession('auth.session-expired');
        await page.getByRole('button', { name: 'Sign out of all other devices' }).click();

        await expect(page).toHaveURL(/\/account\/sign-in\?returnUrl=%2Faccount$/);
        await expect(page.getByRole('status').filter({ hasText: 'Your session expired' }).first()).toBeVisible();
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        // Kept on the device, verbatim, but out of sight until the same account signs in again.
        // (A history save still pending at that moment writes the now empty stores: no phrase of the account.)
        await expect
            .poll(() => page.evaluate(key => localStorage.getItem(key) ?? '', HISTORY_KEY))
            .not.toContain('moon');
        const meta = await page.evaluate(() => localStorage.getItem('nasa-search.sync.v1'));
        expect(JSON.parse(meta ?? '{}')).toMatchObject({
            owner: null,
            hidden: { history: expect.stringContaining('"phrase":"moon"') },
        });
    });

    test('sync FR-024: an account deleted elsewhere is said on its next use', async ({ page, account }) => {
        await openAccount(page, account);
        account.loseSession('auth.account-deleted');
        await page.getByRole('button', { name: 'Sign out of all other devices' }).click();
        await expect(page.getByText('This account no longer exists.').first()).toBeVisible();
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
    });
});
