import type { BrowserContext, Page } from '@playwright/test';

import { expect } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

/** Switches the server to build A or B — a release, for every request from now on — or `down`: no answers. */
export async function serveBuild(page: Pick<Page, 'request'>, build: 'a' | 'b' | 'down'): Promise<void> {
    const response = await page.request.get(`/__build/${build}`);
    expect(await response.text()).toBe(build);
}

/**
 * One complete visit (FR-003): the page opens, the app is ready, the registration gate opens, and the
 * worker has prefetched the whole app and is active. Then `page` is controlled by it after a reload.
 */
export async function completeOneVisit(page: Page, path = '/'): Promise<void> {
    await page.goto(path);
    await expect(page.locator(APP_READY)).toHaveCount(1);
    await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active !== null, undefined, {
        timeout: 30_000,
    });
    await page.reload();
    await expect(page.locator(APP_READY)).toHaveCount(1);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** The device loses, or gets back, its connection — the browser's `offline`/`online` and the worker's network. */
export async function setOnline(context: BrowserContext, online: boolean): Promise<void> {
    await context.setOffline(!online);
}

/** Requests the browser made for the app's own files since `since` (performance entries), by path. */
export async function appFileRequests(page: Page): Promise<string[]> {
    return page.evaluate(() =>
        performance
            .getEntriesByType('resource')
            .map(entry => new URL(entry.name).pathname)
            .filter(path => /\.(js|css|html)$/.test(path)),
    );
}
