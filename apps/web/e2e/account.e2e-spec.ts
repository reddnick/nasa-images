import { mockNasa } from './fixtures/nasa';
import { expect, Locator, Page, test } from './fixtures/test';

const accountButton = (page: Page): Locator => page.getByRole('banner').getByRole('button', { name: /^Account:/ });

async function fillSignUp(page: Page, email: string, password: string): Promise<void> {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
}

async function fillSignIn(page: Page, email: string, password: string): Promise<void> {
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
}

test.describe('accounts: sign-up, sign-in, sign-out', () => {
    test('FR-001, FR-008, FR-009, SC-002: sign up, the header shows the email, a reload keeps it', async ({
        page,
        account,
    }) => {
        await page.goto('/account/sign-up');
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        await fillSignUp(page, 'ann@example.com', 'a long secret');
        const started = Date.now();
        await page.getByRole('button', { name: 'Create account' }).click();
        await expect(accountButton(page)).toHaveAccessibleName('Account: signed in as ann@example.com');
        expect(Date.now() - started).toBeLessThan(2000);
        await expect(page).toHaveURL(/\/search$/);
        expect(account.signedInAs).toBe('ann@example.com');

        await page.reload();
        await expect(accountButton(page)).toHaveAccessibleName('Account: signed in as ann@example.com');
    });

    test('FR-005: sign-up signs in straight away — no confirmation step, nothing about an email', async ({
        page,
        account,
    }) => {
        await page.goto('/account/sign-up');
        await expect(page.getByRole('main')).not.toContainText(/confirm|verif|check your (email|inbox)/i);
        await page.getByLabel('Email').fill('ann@example.com');
        await page.getByLabel('Password', { exact: true }).fill('a long secret');
        await page.getByRole('button', { name: 'Create account' }).click();
        await expect(accountButton(page)).toHaveAccessibleName('Account: signed in as ann@example.com');
        await expect(page.getByRole('main')).not.toContainText(/confirm|verif|check your (email|inbox)/i);
        expect(account.requests.map(request => `${request.method} ${request.path}`)).toEqual([
            'GET /accounts/me',
            'POST /accounts',
            'GET /accounts/me',
        ]);
    });

    test('FR-003: a short password is named before sending; a common one after', async ({ page, account }) => {
        await page.goto('/account/sign-up');
        await fillSignUp(page, 'ann@example.com', 'short');
        await page.getByRole('button', { name: 'Create account' }).click();
        await expect(page.getByRole('alert')).toContainText('Use at least 8 characters.');
        expect(account.requestsTo('POST', '/accounts')).toBe(0);

        await page.getByLabel('Password', { exact: true }).fill('password123');
        await page.getByRole('button', { name: 'Create account' }).click();
        await expect(page.getByRole('alert')).toContainText('This password is too common.');
        expect(account.requestsTo('POST', '/accounts')).toBe(1);
        expect(account.signedInAs).toBeNull();
    });

    test('FR-004, FR-019: signing up with a registered email gives the generic refusal', async ({ page, account }) => {
        account.addAccount('ann@example.com', 'the first secret');
        await page.goto('/account/sign-up');
        await fillSignUp(page, ' Ann@Example.com', 'another secret');
        await page.getByRole('button', { name: 'Create account' }).click();
        const alert = page.getByRole('alert');
        await expect(alert).toContainText('We could not create an account with these details.');
        await expect(alert).not.toContainText(/registered|exists/i);
    });

    test('FR-012: an unknown email and a wrong password read the same', async ({ page, account }) => {
        account.addAccount('ann@example.com', 'the right secret');
        await page.goto('/account/sign-in');
        await fillSignIn(page, 'nobody@example.com', 'whatever it is');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('alert')).toContainText('The email or the password is not correct.');
        const unknownEmail = await page.getByRole('alert').textContent();

        await fillSignIn(page, 'ann@example.com', 'a wrong secret');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
        await expect(page.getByRole('alert')).toHaveText(unknownEmail ?? 'missing');
    });

    test('FR-007: sign in with an existing account', async ({ page, account }) => {
        account.addAccount('ann@example.com', 'the right secret');
        await page.goto('/account/sign-in');
        await fillSignIn(page, 'ann@example.com', 'the right secret');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(accountButton(page)).toHaveAccessibleName('Account: signed in as ann@example.com');
    });

    test('FR-011: a limited sign-in says when to try again and re-enables the button', async ({ page, account }) => {
        account.addAccount('ann@example.com', 'the right secret');
        account.limitNext(2);
        await page.goto('/account/sign-in');
        await fillSignIn(page, 'ann@example.com', 'the right secret');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('alert')).toContainText('Too many attempts. Try again in 2 seconds.');
        await expect(page.getByRole('button', { name: /Try again in \d s/ })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled({ timeout: 4000 });
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(accountButton(page)).toHaveAccessibleName('Account: signed in as ann@example.com');
    });

    test('FR-010: signing out in one tab shows "not signed in" in every tab without a reload', async ({
        page,
        context,
        account,
    }) => {
        account.addAccount('ann@example.com', 'the right secret');
        account.signIn('ann@example.com');
        const other = await context.newPage();
        await other.goto('/search');
        await page.goto('/search');
        await expect(accountButton(other)).toHaveAccessibleName('Account: signed in as ann@example.com');
        await expect(accountButton(page)).toHaveAccessibleName('Account: signed in as ann@example.com');

        await accountButton(page).click();
        await page.getByRole('menuitem', { name: 'Sign out' }).click();

        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        await expect(accountButton(other)).toHaveAccessibleName('Account: not signed in');
        await expect(other.getByText('You were signed out in another tab.')).toBeVisible();
        expect(account.signedInAs).toBeNull();
    });

    test('FR-010 (changed 2026-12-05), sync QA re-test 2 BUG 1: a session ended from another device reads "Your session ended. Sign in again." in every tab, not "signed out in another tab"', async ({
        page,
        context,
        account,
    }) => {
        account.addAccount('ann@example.com', 'the right secret');
        account.signIn('ann@example.com');
        const other = await context.newPage();
        await other.goto('/search');
        await page.goto('/account');
        await expect(accountButton(other)).toHaveAccessibleName('Account: signed in as ann@example.com');
        const signOutOthers = page.getByRole('button', { name: 'Sign out of all other devices' });
        await expect(signOutOthers).toBeVisible();

        // Another device ended this session: the next request of this page is refused.
        account.loseSession('auth.session-expired');
        await signOutOthers.click();

        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        await expect(page.getByText('Your session ended. Sign in again.').first()).toBeVisible();
        await expect(accountButton(other)).toHaveAccessibleName('Account: not signed in');
        await expect(other.getByText('Your session ended. Sign in again.')).toBeVisible();
        await expect(other.getByText('You were signed out in another tab.')).toHaveCount(0);
    });

    test('FR-010, FR-016 (owner 2026-12-05: "Text about the deletion, data as is"): an account deleted in one tab reads as deleted in every tab, not "signed out in another tab"', async ({
        page,
        context,
        account,
    }) => {
        account.addAccount('ann@example.com', 'the right secret');
        account.signIn('ann@example.com');
        const other = await context.newPage();
        await other.goto('/search');
        await page.goto('/account');
        await expect(accountButton(other)).toHaveAccessibleName('Account: signed in as ann@example.com');

        await page.getByRole('button', { name: 'Delete account' }).click();
        await page.getByLabel('Your password').fill('the right secret');
        await page.getByRole('button', { name: 'Delete the account and its synced data' }).click();

        const deleted = 'Your account is deleted. This device is signed out.';
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
        await expect(page.getByText(deleted)).toBeVisible();
        await expect(accountButton(other)).toHaveAccessibleName('Account: not signed in');
        await expect(other.getByText(deleted)).toBeVisible();
        await expect(other.getByText('You were signed out in another tab.')).toHaveCount(0);
    });

    test('US 2 #4, FR-022: with the account service unreachable the app says so and search keeps working', async ({
        page,
        account,
    }) => {
        const nasa = await mockNasa(page, { moon: { total: 3 } });
        account.failAll(0);
        await page.goto('/account/sign-in');
        await expect(accountButton(page)).toHaveAccessibleName('Account: unavailable');
        await fillSignIn(page, 'ann@example.com', 'a secret');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('alert')).toContainText(
            'The account service is unavailable. Everything else keeps working.',
        );

        await page.goto('/search');
        await page.getByRole('combobox', { name: /search phrase/i }).fill('moon');
        await expect(page.getByText('moon image 0')).toBeVisible();
        expect(nasa.requestsFor('moon')).toBeGreaterThan(0);
    });

    test('edge case, slow service: sign-up shows progress and can be cancelled', async ({ page, account }) => {
        await page.goto('/account/sign-up');
        account.delay(3000);
        await fillSignUp(page, 'ann@example.com', 'a long secret');
        await page.getByRole('button', { name: 'Create account' }).click();
        await expect(page.getByRole('button', { name: /Creating the account/ })).toBeDisabled();
        await expect(page.getByLabel('Email')).not.toBeEditable();
        await page.getByRole('button', { name: 'Cancel' }).click();
        await expect(page.getByRole('button', { name: 'Create account' })).toBeEnabled();
        await expect(page.getByRole('button', { name: 'Cancel' })).toHaveCount(0);
    });

    test('the account page asks a signed-out user to sign in and returns there', async ({ page, account }) => {
        account.addAccount('ann@example.com', 'the right secret');
        await page.goto('/account');
        await expect(page).toHaveURL(/\/account\/sign-in\?returnUrl=%2Faccount$/);
        await fillSignIn(page, 'ann@example.com', 'the right secret');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page).toHaveURL(/\/account$/);
        await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
    });

    test('edge case, cookies blocked: sign-in fails with a message to allow cookies', async ({ page, account }) => {
        account.addAccount('ann@example.com', 'the right secret');
        account.blockCookies();
        await page.goto('/account/sign-in');
        await fillSignIn(page, 'ann@example.com', 'the right secret');
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('alert')).toContainText('Allow cookies for this site to sign in.');
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');
    });

    test('edge case, cookies blocked (changed 2026-12-04): sign-up says the account exists and leads to sign-in', async ({
        page,
        account,
    }) => {
        account.blockCookies();
        await page.goto('/account/sign-up');
        await fillSignUp(page, 'ann@example.com', 'a long secret');
        await page.getByRole('button', { name: 'Create account' }).click();

        await expect(page.getByText('Your account was created')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);
        expect(account.hasAccount('ann@example.com')).toBe(true);
        await expect(accountButton(page)).toHaveAccessibleName('Account: not signed in');

        await page.getByRole('main').getByRole('link', { name: 'Sign in', exact: true }).click();
        await expect(page).toHaveURL(/\/account\/sign-in$/);
    });
});
