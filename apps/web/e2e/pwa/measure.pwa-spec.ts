import { devices } from '@playwright/test';

import { mockNasa } from '../fixtures/nasa';
import { expect, Page, test } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

import { completeOneVisit, serveBuild } from './pwa';

const { defaultBrowserType: _browser, ...PIXEL_7 } = devices['Pixel 7'];
test.use(PIXEL_7);

const RUNS = 5;
/** The audit's throttled mobile profile (as `e2e/perf/first-page.perf-spec.ts`): Pixel 7, 4× CPU, slow 4G. */
const SLOW_4G = {
    offline: false,
    latency: 562.5,
    downloadThroughput: (1474.56 * 1024) / 8,
    uploadThroughput: (675 * 1024) / 8,
};

const median = (values: readonly number[]): number =>
    [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;

async function throttle(page: Page): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
}

/**
 * platform/pwa SC-001 and SC-003 on the throttled mobile profile (T697), Chromium: medians of 5 opens after
 * one complete visit — online (a repeat visit) and with the network gone (an offline start). Printed, and
 * held to the spec's limits.
 */
test.describe('platform/pwa: measurements on the throttled mobile profile', () => {
    test.beforeEach(async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'Chromium only: CPU throttling is a CDP call');
        await serveBuild(page, 'a');
    });

    test.afterEach(async ({ page }) => serveBuild(page, 'a'));

    test('SC-001: a repeat visit accepts typing within 1 s; SC-003: an offline start shows the history within 2 s', async ({
        page,
        context,
    }) => {
        test.setTimeout(180_000);
        await mockNasa(context, {});
        await page.addInitScript(() => {
            if (localStorage.getItem('nasa-search.history.v1') !== null) return;
            const entry = {
                phrase: 'moon landing',
                firstUsedAt: 1,
                lastUsedAt: 2,
                useCount: 1,
                openCount: 0,
                lastMatchCount: 3,
            };
            localStorage.setItem('nasa-search.history.v1', JSON.stringify({ version: 1, entries: [entry] }));
        });
        await completeOneVisit(page);
        await page.close();

        const repeat: number[] = [];
        for (let run = 0; run < RUNS; run++) {
            const tab = await context.newPage();
            await throttle(tab);
            const start = Date.now();
            await tab.goto('/', { waitUntil: 'commit' });
            await expect(tab.locator(APP_READY)).toHaveCount(1, { timeout: 30_000 });
            await expect(tab.getByRole('combobox', { name: 'Search phrase' })).toBeEditable();
            repeat.push(Date.now() - start);
            await tab.close();
        }

        const offline: number[] = [];
        const control = await context.newPage();
        await serveBuild(control, 'down');
        for (let run = 0; run < RUNS; run++) {
            const tab = await context.newPage();
            await throttle(tab);
            const start = Date.now();
            await tab.goto('/', { waitUntil: 'commit' });
            await expect(
                tab.getByRole('listbox', { name: /suggestions/i }).getByRole('option', { name: /moon landing/ }),
            ).toBeVisible({ timeout: 30_000 });
            offline.push(Date.now() - start);
            await tab.close();
        }

        process.stdout.write(
            `T697 throttled mobile — SC-001 repeat visit ms: ${repeat.join(', ')} (median ${median(repeat)}); ` +
                `SC-003 offline start ms: ${offline.join(', ')} (median ${median(offline)})\n`,
        );
        expect(median(repeat)).toBeLessThan(1000);
        expect(Math.max(...offline)).toBeLessThan(2000);
    });
});
