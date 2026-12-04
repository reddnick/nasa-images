import AxeBuilder from '@axe-core/playwright';

import { AccountMock } from './fixtures/account';
import { expect, Locator, Page, test } from './fixtures/test';

const LONG_EMAIL = 'a.rather.long.email.address.for.testing@example-domain.com';

const PAGES = [
    { name: 'sign-in', path: '/account/sign-in', heading: 'Sign in', signedIn: false },
    { name: 'sign-up', path: '/account/sign-up', heading: 'Create an account', signedIn: false },
    { name: 'account', path: '/account', heading: 'Your account', signedIn: true },
    { name: 'privacy policy', path: '/privacy', heading: 'Privacy Policy', signedIn: false },
] as const;

async function open(page: Page, account: AccountMock, path: string, heading: string, signedIn: boolean): Promise<void> {
    if (signedIn) {
        account.addAccount(LONG_EMAIL, 'the right secret');
        account.signIn(LONG_EMAIL);
    }
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
}

test.describe('accounts: accessibility (SC-008)', () => {
    for (const { name, path, heading, signedIn } of PAGES) {
        test(`SC-008: no serious or critical axe violation on ${name}`, async ({ page, account }) => {
            await open(page, account, path, heading, signedIn);
            const results = await new AxeBuilder({ page }).analyze();
            const serious = results.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
            expect(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
        });

        test(`SC-008: ${name} has no horizontal scroll at 360 px`, async ({ page, account }) => {
            await page.setViewportSize({ width: 360, height: 740 });
            await open(page, account, path, heading, signedIn);
            const overflow = await page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
            );
            expect(overflow).toBeLessThanOrEqual(0);
        });
    }

    test('SC-008: an error after submit is announced and focused, its items lead to the fields', async ({ page }) => {
        await page.goto('/account/sign-up');
        await page.getByRole('button', { name: 'Create account' }).click();
        const summary = page.getByRole('alert');
        await expect(summary).toBeFocused();
        await summary.getByRole('button', { name: 'Enter your email.' }).click();
        await expect(page.getByLabel('Email')).toBeFocused();
    });

    test('SC-008: sign-up works with the keyboard alone', async ({ page, account }) => {
        await page.goto('/account/sign-up');
        await expect(page.getByRole('heading', { level: 1, name: 'Create an account' })).toBeFocused();
        for (let presses = 0; presses < 10; presses++) {
            if (await page.getByLabel('Email').evaluate(element => element === document.activeElement)) break;
            await page.keyboard.press('Tab');
        }
        await expect(page.getByLabel('Email')).toBeFocused();
        await page.keyboard.type('ann@example.com');
        await page.keyboard.press('Tab');
        await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
        await page.keyboard.type('a long secret');
        await page.keyboard.press('Enter');
        await expect(page.getByRole('banner').getByRole('button', { name: /^Account:/ })).toHaveAccessibleName(
            'Account: signed in as ann@example.com',
        );
        expect(account.signedInAs).toBe('ann@example.com');
    });

    test('SC-008: the lazily loaded header menu opens and closes with the keyboard alone', async ({ page }) => {
        await page.goto('/search');
        // The search page focuses its field once it has loaded; start after that, as a user would.
        await expect(page.getByRole('combobox', { name: /search phrase/i })).toBeFocused();
        const button = page.getByRole('banner').getByRole('button', { name: 'Account: not signed in' });
        await button.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('menuitem', { name: 'Sign in' })).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect(page.getByRole('menuitem', { name: 'Create account' })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menu')).toHaveCount(0);
        await expect(page.getByRole('banner').getByRole('button', { name: 'Account: not signed in' })).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('menuitem', { name: 'Sign in' })).toBeFocused();
    });

    for (const form of [
        { path: '/account/sign-in', submit: 'Sign in' },
        { path: '/account/sign-up', submit: 'Create account' },
    ]) {
        test(`QA re-test 2026-12-04: after an empty submit on ${form.path}, every keystroke stays in the field and Tab follows the DOM`, async ({
            page,
        }) => {
            await page.goto(form.path);
            await page.getByRole('button', { name: form.submit }).click();
            await expect(page.getByRole('alert')).toBeFocused();

            const email = page.getByLabel('Email');
            await email.click();
            await email.pressSequentially('ann@example.com', { delay: 60 });
            await expect(email).toHaveValue('ann@example.com');
            await expect(email).toBeFocused();

            await page.keyboard.press('Tab');
            const password = page.getByLabel('Password', { exact: true });
            await expect(password).toBeFocused();
            await page.keyboard.type('xyz secret', { delay: 60 });
            await expect(password).toHaveValue('xyz secret');
            await expect(password).toBeFocused();
        });
    }

    for (const width of [360, 400]) {
        test(`QA 2026-12-04: at ${width} px the password hint overlaps neither the policy sentence nor the button`, async ({
            page,
            account,
        }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.goto('/account/sign-up');
            const signUpHint = page.locator('mat-hint').filter({ hasText: '8 to 128 characters' });
            await expectApart(signUpHint, page.getByText('By creating an account you accept the'));

            await open(page, account, '/account', 'Your account', true);
            const change = page
                .locator('section')
                .filter({ has: page.getByRole('heading', { name: 'Change password' }) });
            await expectApart(
                change.locator('mat-hint').filter({ hasText: '8 to 128 characters' }),
                change.getByRole('button', { name: 'Change password' }),
            );
        });
    }
});

/** The two boxes share no pixel row (the QA measured the hint running into the next line). */
async function expectApart(upper: Locator, lower: Locator): Promise<void> {
    const top = await upper.boundingBox();
    const bottom = await lower.boundingBox();
    expect(top, 'upper box').not.toBeNull();
    expect(bottom, 'lower box').not.toBeNull();
    if (top && bottom) expect(top.y + top.height).toBeLessThanOrEqual(bottom.y);
}
