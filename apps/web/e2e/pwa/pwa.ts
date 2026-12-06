import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

import type { BrowserContext, Page } from '@playwright/test';

import { PIXEL, VIEWER_IMAGE, viewerPicture } from '../fixtures/nasa';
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

/**
 * The API's image proxy (FR-011, ADR-0012), mocked for the context: a `~medium` picture at the size the
 * NASA mock promises, a 1×1 pixel for anything else. Counts the requests.
 */
export async function mockImageProxy(context: BrowserContext): Promise<{ readonly requests: string[] }> {
    const requests: string[] = [];
    await context.route('**/api/v1/image-assets/**', async route => {
        const url = route.request().url();
        requests.push(new URL(url).pathname);
        await route.fulfill({
            status: 200,
            contentType: 'image/png',
            body: url.includes('~medium') ? viewerPicture(VIEWER_IMAGE) : PIXEL,
        });
    });
    return { requests };
}

/** How many items the Offline Store holds (IndexedDB `nasa-search-offline`, `entries`). */
export function savedCount(page: Page): Promise<number> {
    return page.evaluate(
        () =>
            new Promise<number>(resolve => {
                const open = indexedDB.open('nasa-search-offline');
                open.onerror = (): void => resolve(-1);
                open.onsuccess = (): void => {
                    const db = open.result;
                    if (!db.objectStoreNames.contains('entries')) {
                        db.close();
                        resolve(0);
                        return;
                    }
                    const count = db.transaction('entries').objectStore('entries').count();
                    count.onsuccess = (): void => {
                        db.close();
                        resolve(count.result);
                    };
                    count.onerror = (): void => resolve(-1);
                };
            }),
    );
}

/** The `main` script file of a build on disk (`dist/pwa/<build>/index.csr.html`). */
export function mainOfBuild(build: 'a' | 'b'): string {
    const html = readFileSync(resolvePath(__dirname, `../../dist/pwa/${build}/index.csr.html`), 'utf8');
    const found = /main-[\w-]+\.js/.exec(html)?.[0];
    if (!found) throw new Error(`no main script in build ${build}`);
    return found;
}

/** The `main` script the page runs — which version of the app it is. */
export function mainOfPage(page: Page): Promise<string> {
    // During a reload the old document is gone: no version yet, ask again.
    return page
        .evaluate(
            () =>
                Array.from(document.scripts)
                    .map(script => /main-[\w-]+\.js/.exec(script.src)?.[0] ?? '')
                    .find(name => name !== '') ?? '',
        )
        .catch(() => '');
}
