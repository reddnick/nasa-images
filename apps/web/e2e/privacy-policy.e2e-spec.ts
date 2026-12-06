import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { expect, Locator, Page, test } from './fixtures/test';

/** The policy as written for the spec (FR-023, SC-009): the page must say every word of it. */
function policyBlocks(testDir: string): string[] {
    const markdown = readFileSync(resolve(testDir, '../../../docs/specs/auth/accounts/privacy-policy.md'), 'utf8');
    // The blockquote above the title is a note for readers of the repository, not part of the policy.
    const body = markdown.slice(markdown.indexOf('# Privacy Policy'));
    const blocks: string[] = [];
    for (const chunk of body.split(/\n\s*\n/)) {
        const lines = chunk.split('\n').filter(line => line.trim() !== '');
        if (lines.length === 0) continue;
        if (lines.every(line => /^(- |\s)/.test(line))) {
            // A list: one block per item, continuation lines joined.
            for (const item of chunk.split(/\n(?=- )/)) blocks.push(item.replace(/^- /, ''));
        } else {
            blocks.push(lines.join(' ').replace(/^#+ /, ''));
        }
    }
    return blocks.map(plain).filter(block => block !== '');
}

/** Markdown syntax off, whitespace collapsed. */
function plain(text: string): string {
    return (
        text
            .replace(/\*\*(.+?)\*\*/g, '$1')
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            // An autolink (`<name@example.com>`, `<https://…>`) reads as its text on the page.
            .replace(/<((?:https?:\/\/|[^<>\s@]+@)[^<>\s]+)>/g, '$1')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/\s+/g, ' ')
            .trim()
    );
}

const policyLink = (scope: Page | Locator): Locator => scope.getByRole('link', { name: /privacy policy/i });

test.describe('accounts: privacy policy', () => {
    test('FR-023, SC-009: the page says every heading, paragraph and list item of privacy-policy.md', async ({
        page,
    }) => {
        const blocks = policyBlocks(test.info().project.testDir);
        expect(blocks.length).toBeGreaterThan(20);
        await page.goto('/privacy');
        const text = plain(await page.locator('article').innerText());
        const missing = blocks.filter(block => !text.includes(block));
        expect(missing).toEqual([]);
        await expect(page).toHaveTitle('Privacy policy · NASA Image Search');
    });

    test('FR-023: readable without an account', async ({ page, account }) => {
        await page.goto('/privacy');
        await expect(page).toHaveURL(/\/privacy$/);
        await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
        expect(account.signedInAs).toBeNull();
    });

    test('FR-006, FR-023: linked from sign-up (in a new tab), sign-in, the account page and the header menu', async ({
        page,
        account,
    }) => {
        await page.goto('/account/sign-up');
        const fromSignUp = page.locator('form').getByRole('link', { name: /privacy policy/i });
        await expect(fromSignUp).toHaveAttribute('href', '/privacy');
        await expect(fromSignUp).toHaveAttribute('target', '_blank');
        await expect(fromSignUp).toContainText('opens in a new tab');

        await page.goto('/account/sign-in');
        await expect(policyLink(page.getByRole('main'))).toHaveAttribute('href', '/privacy');

        await page
            .getByRole('banner')
            .getByRole('button', { name: /^Account:/ })
            .click();
        await expect(page.getByRole('menuitem', { name: 'Privacy policy' })).toHaveAttribute('href', '/privacy');
        await page.keyboard.press('Escape');

        account.addAccount('ann@example.com', 'the right secret');
        account.signIn('ann@example.com');
        await page.goto('/account');
        await policyLink(page.getByRole('main')).click();
        await expect(page).toHaveURL(/\/privacy$/);
    });
});
