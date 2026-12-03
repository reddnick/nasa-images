import { expect, Locator, Page, test } from '@playwright/test';

const EMAIL = `live-${Date.now()}@example.com`;
const FIRST_PASSWORD = 'a first long secret';
const SECOND_PASSWORD = 'a second long secret';

const accountButton = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: /^Account:/ });

test('SC-001, SC-007, FR-020: one account from sign-up to deletion against the real API', async ({ page }) => {
    test.setTimeout(180_000);

    // SC-001: from "sign up" to a signed-in device in under 30 seconds.
    const started = Date.now();
    await page.goto('/account/sign-up');
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password', { exact: true }).fill(FIRST_PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(accountButton(page)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);
    expect(Date.now() - started).toBeLessThan(30_000);

    // FR-020: the session cookie is not readable by scripts in the page.
    expect(await page.evaluate(() => document.cookie)).not.toContain('session');
    const cookies = await page.context().cookies();
    expect(cookies.find(cookie => cookie.name.endsWith('session'))?.httpOnly).toBe(true);

    // FR-008: a reload keeps the session.
    await page.reload();
    await expect(accountButton(page)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);

    // FR-010: sign out.
    await accountButton(page).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');

    // FR-012: a wrong password is refused with the generic message.
    await page.goto('/account/sign-in');
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password', { exact: true }).fill('not the password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('The email or the password is not correct.');

    // FR-011: that failure paused the email for 1 s; the real API answers 429 until it passes.
    await page.waitForTimeout(1500);

    // FR-007: the right one signs in.
    await page.getByLabel('Password', { exact: true }).fill(FIRST_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(accountButton(page)).toHaveAccessibleName(`Account: signed in as ${EMAIL}`);

    // FR-015: change the password.
    await page.goto('/account');
    const change = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Change password' }) });
    await change.getByLabel('Current password').fill(FIRST_PASSWORD);
    await change.getByLabel('New password').fill(SECOND_PASSWORD);
    await change.getByRole('button', { name: 'Change password' }).click();
    await expect(change.getByRole('status')).toContainText('Password changed.');

    // FR-016: delete with the password.
    await page.getByRole('button', { name: 'Delete account' }).click();
    await page.getByLabel('Your password').fill(SECOND_PASSWORD);
    await page.getByRole('button', { name: 'Delete the account and its synced data' }).click();
    await expect(page).toHaveURL(/\/search$/);
    await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');

    // SC-007: the old credentials no longer sign in.
    await page.goto('/account/sign-in');
    await page.getByLabel('Email').fill(EMAIL);
    await page.getByLabel('Password', { exact: true }).fill(SECOND_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toContainText('The email or the password is not correct.');
    await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
});
