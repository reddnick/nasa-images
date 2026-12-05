import { devices, expect, test } from '@playwright/test';

import { mockAccount } from '../fixtures/account';
import { mockNasa } from '../fixtures/nasa';

/**
 * platform/prerender SC-006 and SC-007 on the audit's throttled mobile
 * profile (as `first-page.perf-spec.ts`): Pixel 7, 4× CPU, slow 4G, a fresh
 * context per attempt (empty cache), NASA mocked with a 700 ms answer.
 * Run on the prerender build (`pnpm build`) and on the `csr` build
 * (`pnpm build:csr`) of the same commit, then compare. Measurements, not
 * gates: `pnpm --filter web perf:takeover`. With `COMPARE_BASE_URL` (a second
 * `serve-dist` on the other build), SC-007 alternates its loads between the
 * two, so a busy machine slows both alike.
 */

const ATTEMPTS = 20;
const EMAIL = 'ann@example.com';
const SLOW_4G = {
    offline: false,
    latency: 562.5,
    downloadThroughput: (1474.56 * 1024) / 8,
    uploadThroughput: (675 * 1024) / 8,
};

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

test.describe.configure({ mode: 'serial' });

test('SC-006: "moon" typed as soon as the field shows is kept, searched once, focus unmoved — 20 attempts', async ({
    browser,
    baseURL,
}) => {
    test.setTimeout(600_000);
    const outcomes: string[] = [];
    let kept = 0;
    let searchedOnce = 0;
    let focusKept = 0;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        const { defaultBrowserType: _, ...pixel7 } = devices['Pixel 7'];
        const context = await browser.newContext({ ...pixel7, ignoreHTTPSErrors: true });
        try {
            await mockAccount(context);
            const page = await context.newPage();
            const nasa = await mockNasa(page, { moon: { total: 120, delayMs: 700 } });
            const cdp = await context.newCDPSession(page);
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            await cdp.send('Network.enable');
            await cdp.send('Network.emulateNetworkConditions', SLOW_4G);

            await page.goto(`${baseURL}/`, { waitUntil: 'commit' });
            const field = page.getByRole('combobox', { name: 'Search phrase' });
            await expect(field).toBeVisible({ timeout: 30_000 });
            const wasReady = await page.locator('html[data-app-ready]').count();
            await page.keyboard.type('moon');
            await expect(page.locator('html[data-app-ready]')).toHaveCount(1, { timeout: 30_000 });
            await expect(page.getByRole('listbox', { name: /results/i })).toBeVisible({ timeout: 30_000 });
            await page.waitForTimeout(1_500);

            const value = await field.inputValue();
            const isFocused = await field.evaluate(input => input === document.activeElement);
            const searches = nasa.requestsFor('moon');
            if (value === 'moon') kept++;
            if (searches === 1 && nasa.requests.length === 1) searchedOnce++;
            if (isFocused) focusKept++;
            outcomes.push(
                `attempt ${attempt + 1}: typed ${wasReady ? 'after' : 'before'} takeover, field "${value}", ` +
                    `${searches} search(es) for moon of ${nasa.requests.length}, focus ${isFocused ? 'kept' : 'MOVED'}`,
            );
        } finally {
            await context.close();
        }
    }
    const summary = [
        ...outcomes,
        `SC-006 of ${ATTEMPTS}: kept ${kept}, searched once ${searchedOnce}, focus kept ${focusKept}`,
    ].join('\n');
    process.stdout.write(`${summary}\n`);
    await test.info().attach('takeover-typing', { body: summary, contentType: 'text/plain' });
});

test('SC-007: a signed-in device never shows the sign-in offer; when the email appears — 20 loads', async ({
    browser,
    baseURL,
}) => {
    test.setTimeout(600_000);
    const compareBaseUrl = process.env['COMPARE_BASE_URL'];
    const targets = compareBaseUrl ? [baseURL ?? '', compareBaseUrl] : [baseURL ?? ''];
    const emailAt = new Map<string, number[]>(targets.map(target => [target, []]));
    let offered = 0;
    for (let attempt = 0; attempt < ATTEMPTS * targets.length; attempt++) {
        const target = targets[attempt % targets.length] ?? '';
        const { defaultBrowserType: _, ...pixel7 } = devices['Pixel 7'];
        const context = await browser.newContext({ ...pixel7, ignoreHTTPSErrors: true });
        try {
            const account = await mockAccount(context);
            account.addAccount(EMAIL, 'correct horse battery');
            account.signIn(EMAIL);
            const page = await context.newPage();
            await mockNasa(page, {});
            // Every account state the header shows, from the first parse, with when it showed.
            await page.addInitScript(() => {
                const trail: { t: number; label: string }[] = [];
                Object.assign(window, { accountTrail: trail });
                new MutationObserver(() => {
                    const label = document.querySelector('app-account-menu button')?.getAttribute('aria-label');
                    if (label && trail.at(-1)?.label !== label) trail.push({ t: performance.now(), label });
                }).observe(document, { subtree: true, childList: true, attributes: true });
            });
            const cdp = await context.newCDPSession(page);
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            await cdp.send('Network.enable');
            await cdp.send('Network.emulateNetworkConditions', SLOW_4G);

            await page.goto(`${target}/`, { waitUntil: 'commit' });
            await expect(page.getByRole('button', { name: `Account: signed in as ${EMAIL}` })).toBeVisible({
                timeout: 30_000,
            });
            const trail = await page.evaluate(
                () => (window as unknown as { accountTrail: { t: number; label: string }[] }).accountTrail,
            );
            if (trail.some(step => /not signed in/i.test(step.label))) offered++;
            emailAt.get(target)?.push(trail.find(step => step.label.includes(EMAIL))?.t ?? Number.NaN);
        } finally {
            await context.close();
        }
    }
    const summary = [
        `SC-007 of ${ATTEMPTS * targets.length}: the sign-in offer shown ${offered} times`,
        ...[...emailAt].map(
            ([target, times]) =>
                `  ${target}: email shown at median ${Math.round(median(times))} ms ` +
                `(min ${Math.round(Math.min(...times))}, max ${Math.round(Math.max(...times))})`,
        ),
    ].join('\n');
    process.stdout.write(`${summary}\n`);
    await test.info().attach('takeover-account', { body: summary, contentType: 'text/plain' });
    expect([...emailAt.values()].flat().every(Number.isFinite)).toBe(true);
});
