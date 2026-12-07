import { VIEWER_IMAGE, mockNasa } from '../fixtures/nasa';
import { expect, Locator, Page, test } from '../fixtures/test';
import { APP_READY } from '../prebuilt/app-scripts';

import { completeOneVisit, mockImageProxy, savedCount, serveBuild, setOnline } from './pwa';

const ANNOTATIONS_KEY = 'nasa-search.annotations.v1';
const field = (page: Page): Locator => page.getByRole('combobox', { name: 'Search phrase' });
const viewer = (page: Page, index: number): Locator =>
    page.getByRole('dialog', { name: new RegExp(`moon image ${index}$`, 'i') });

/** The list's viewport scrolled to its end, until the tail says what it is doing. */
async function scrollToEnd(page: Page, tail: string): Promise<void> {
    await expect
        .poll(async () => {
            await page
                .locator('cdk-virtual-scroll-viewport')
                .evaluate(element => element.scrollTo(0, element.scrollHeight));
            return page.getByText(tail).count();
        })
        .toBeGreaterThan(0);
}

/** Draws a triangle on the editor's canvas once it has measured itself (as the annotations e2e does). */
async function drawTriangle(page: Page, surface: Locator): Promise<void> {
    await expect
        .poll(() =>
            surface.evaluate(element => {
                if (!(element instanceof HTMLCanvasElement)) return false;
                return Math.abs(element.width - element.getBoundingClientRect().width * devicePixelRatio) <= 1;
            }),
        )
        .toBe(true);
    const box = await surface.boundingBox();
    if (!box) throw new Error('the canvas is not laid out');
    const scale = box.width / VIEWER_IMAGE.width;
    const points = [
        { x: 40, y: 40 },
        { x: 140, y: 40 },
        { x: 90, y: 120 },
        { x: 40, y: 40 },
    ];
    for (const point of points) await page.mouse.click(box.x + point.x * scale, box.y + point.y * scale);
}

/**
 * platform/pwa User Story 2 (FR-005–FR-012, FR-019, SC-003–SC-005) in Chromium: the routes reach the
 * worker's requests there only (T680).
 */
test.describe('platform/pwa: the app works offline', () => {
    test.beforeEach(async ({ page, browserName }) => {
        test.skip(
            browserName !== 'chromium',
            'Chromium only: its routes alone reach the worker (T680); the rest is the manual matrix (T698)',
        );
        await serveBuild(page, 'a');
    });

    test('User Story 2: saved results, thumbnails and images offline; a new phrase says it needs a connection; reconnecting resumes', async ({
        page,
        context,
    }) => {
        const nasa = await mockNasa(context, { moon: { total: 120 }, mars: { total: 2 } });
        const proxy = await mockImageProxy(context);
        await page.addInitScript(
            ({ key, value }) => {
                if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
            },
            {
                key: ANNOTATIONS_KEY,
                value: {
                    version: 1,
                    images: [{ id: 'moon-0', frameWidth: VIEWER_IMAGE.width, frameHeight: VIEWER_IMAGE.height }],
                    polygons: [
                        {
                            id: 'seeded',
                            imageId: 'moon-0',
                            vertices: [
                                { x: 200, y: 60 },
                                { x: 300, y: 60 },
                                { x: 300, y: 160 },
                            ],
                            rotation: 0,
                            colorIndex: 0,
                            order: 0,
                            createdAt: 1,
                        },
                    ],
                },
            },
        );
        await completeOneVisit(page);

        // Online: search, let the shown rows' thumbnails save, open the first image so it saves too.
        await field(page).fill('moon');
        await expect(page.locator('#result-moon-0')).toBeVisible();
        await expect.poll(() => proxy.requests.filter(path => path.includes('~thumb')).length).toBeGreaterThan(3);
        await page.locator('#result-moon-0').click();
        await expect(viewer(page, 0).locator('img')).toBeVisible();
        await expect.poll(() => proxy.requests.some(path => path.includes('moon-0~medium'))).toBe(true);
        await expect.poll(() => savedCount(page)).toBeGreaterThan(5);
        await page.keyboard.press('Escape');
        await expect(viewer(page, 0)).toBeHidden();
        const shownOnline = proxy.requests.filter(path => path.includes('~thumb')).length;

        // Offline: the app starts from the device and says it is offline (FR-019).
        await setOnline(context, false);
        await page.reload();
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(page.getByRole('banner').getByText('Offline', { exact: true })).toBeVisible();
        const requestsBefore = nasa.requests.length;

        // FR-005, FR-009, SC-004: the history suggests "moon"; its saved results show with their time.
        await field(page).fill('mo');
        await page
            .getByRole('listbox', { name: /suggestions/i })
            .getByRole('option', { name: /moon/ })
            .click();
        const searchedAt = Date.now();
        await expect(page.locator('#result-moon-0')).toBeVisible();
        const resultsMs = Date.now() - searchedAt;
        await expect(page.getByText(/^Saved (just now|\d+ minutes? ago)$/)).toBeVisible();
        await expect(page.locator('#result-moon-0 img')).toHaveAttribute('src', /^blob:/);

        // FR-009: scrolling past the saved batch ends with a message, not a request.
        await scrollToEnd(page, 'More results need a connection');
        // FR-011, FR-012: a row never shown online had its thumbnail neither downloaded nor saved.
        await expect(page.locator('#result-moon-49 [aria-label="Needs a connection"]')).toBeVisible();
        expect(proxy.requests.some(path => path.includes('moon-49~thumb'))).toBe(false);

        // FR-006, SC-004, SC-005: the saved image opens with its polygon, and drawing works.
        await page.locator('cdk-virtual-scroll-viewport').evaluate(element => element.scrollTo(0, 0));
        const openedAt = Date.now();
        await page.locator('#result-moon-0').click();
        await expect(viewer(page, 0).locator('img')).toHaveAttribute('src', /^blob:/);
        await expect(viewer(page, 0).getByTestId('count')).toHaveText('1 polygon');
        const imageMs = Date.now() - openedAt;
        await drawTriangle(page, viewer(page, 0).getByRole('application', { name: /polygon editor/i }));
        await expect(viewer(page, 0).getByTestId('count')).toHaveText('2 polygons');
        expect(await page.evaluate(key => localStorage.getItem(key) ?? '', ANNOTATIONS_KEY)).toContain('"moon-0"');
        await page.keyboard.press('Escape');

        // FR-012, User Story 2 scenario 5: an image never opened is not available offline; Try again asks nothing.
        await page.locator('#result-moon-1').click();
        const unavailable = viewer(page, 1).getByRole('alert');
        await expect(unavailable).toContainText('This image is not available offline');
        const proxied = proxy.requests.length;
        await unavailable.getByRole('button', { name: 'Try again' }).click();
        await expect(viewer(page, 1).getByRole('alert')).toContainText('This image is not available offline');
        expect(proxy.requests.length).toBe(proxied);
        await page.keyboard.press('Escape');

        // FR-009: a phrase without saved results says it needs a connection and is not remembered.
        await field(page).fill('jupiter');
        await expect(page.getByText('“jupiter” needs a connection')).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem('nasa-search.history.v1') ?? '')).not.toContain(
            'jupiter',
        );
        expect(nasa.requests.length).toBe(requestsBefore);

        // User Story 2 scenario 6, FR-019: back online, the indicator goes and the next search uses the network.
        await setOnline(context, true);
        await expect(page.getByRole('banner').getByText('Offline', { exact: true })).toBeHidden({ timeout: 1000 });
        await field(page).fill('mars');
        await expect(page.locator('#result-mars-0')).toBeVisible();
        expect(nasa.requestsFor('mars')).toBe(1);

        expect(shownOnline).toBeLessThan(50);
        process.stdout.write(
            `SC-004 offline: saved results ${resultsMs} ms, saved image with polygons ${imageMs} ms\n`,
        );
    });

    test('annotations/annotated-images User Story 5, FR-019: offline the panel lists every image, marks those not saved, opens the saved one; the marks go within 1 s online', async ({
        page,
        context,
    }) => {
        const nasa = await mockNasa(context, { moon: { total: 3 } });
        const proxy = await mockImageProxy(context);
        const polygon = (id: string, imageId: string, at: number): object => ({
            id,
            imageId,
            vertices: [
                { x: 200, y: 60 },
                { x: 300, y: 60 },
                { x: 300, y: 160 },
            ],
            rotation: 0,
            colorIndex: 0,
            order: 0,
            createdAt: at,
        });
        await page.addInitScript(
            ({ key, value }) => {
                if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
            },
            {
                key: ANNOTATIONS_KEY,
                value: {
                    version: 1,
                    images: [
                        { id: 'moon-0', frameWidth: 400, frameHeight: 300, title: 'moon image 0' },
                        { id: 'moon-1', frameWidth: 400, frameHeight: 300, title: 'moon image 1' },
                    ],
                    polygons: [polygon('a', 'moon-0', 2), polygon('b', 'moon-1', 1)],
                },
            },
        );
        await completeOneVisit(page);
        const control = page.getByRole('button', { name: 'Images with polygons' });
        const panel = page.getByRole('listbox', { name: 'Images with polygons' });
        const item = (title: string): Locator => panel.getByRole('option', { name: new RegExp(`^${title},`) });

        // QA 2026-12-07 BUG 1: online, "moon" is searched, so the shown rows' thumbnails are saved (PWA FR-011).
        await field(page).fill('moon');
        await expect(page.locator('#result-moon-0')).toBeVisible();
        await expect.poll(() => proxy.requests.filter(path => path.includes('~thumb')).length).toBeGreaterThan(1);
        await field(page).fill('');

        // Online: A is opened from the panel, so its larger image is saved (PWA FR-011) — B never is.
        await control.click();
        await item('moon image 0').click();
        await expect(viewer(page, 0).locator('img')).toBeVisible();
        await expect.poll(() => proxy.requests.some(path => path.includes('moon-0~medium'))).toBe(true);
        await page.keyboard.press('Escape');
        await expect(viewer(page, 0)).toBeHidden();
        await page.keyboard.press('Escape');
        await expect(panel).toBeHidden();
        const lookupsOnline = nasa.lookups.length;

        // Offline: the same two images; B says it needs a connection, A does not (scenario 2, 3).
        await setOnline(context, false);
        await control.click();
        await expect(panel.getByRole('option')).toHaveCount(2);
        await expect(item('moon image 1')).toHaveAccessibleName('moon image 1, 1 polygon, needs a connection');
        await expect(item('moon image 0')).toHaveAccessibleName('moon image 0, 1 polygon');
        await expect(item('moon image 1').getByText('Needs a connection')).toBeVisible();
        // QA 2026-12-07 BUG 1: a thumbnail saved on the device is shown offline, not the placeholder.
        await expect(item('moon image 0').locator('img')).toHaveAttribute('src', /^blob:/);
        await expect(item('moon image 0').getByTestId('thumbnail-placeholder')).toHaveCount(0);

        // Scenario 1: A opens from its saved copy with its polygon, and drawing works.
        await item('moon image 0').click();
        await expect(viewer(page, 0).locator('img')).toHaveAttribute('src', /^blob:/);
        await expect(viewer(page, 0).getByTestId('count')).toHaveText('1 polygon');
        await drawTriangle(page, viewer(page, 0).getByRole('application', { name: /polygon editor/i }));
        await expect(viewer(page, 0).getByTestId('count')).toHaveText('2 polygons');
        await page.keyboard.press('Escape');
        await expect(viewer(page, 0)).toBeHidden();

        // Scenario 2: B opens on "not available offline"; Try again asks nothing; its polygon stays.
        await item('moon image 1').click();
        const unavailable = viewer(page, 1).getByRole('alert');
        await expect(unavailable).toContainText('This image is not available offline');
        await expect(viewer(page, 1).getByTestId('count')).toHaveText('1 polygon');
        const proxied = proxy.requests.length;
        await unavailable.getByRole('button', { name: 'Try again' }).click();
        await expect(viewer(page, 1).getByRole('alert')).toContainText('This image is not available offline');
        expect(proxy.requests.length).toBe(proxied);
        expect(nasa.lookups.length).toBe(lookupsOnline);
        await page.keyboard.press('Escape');
        await expect(viewer(page, 1)).toBeHidden();

        // Scenario 4: back online, the mark goes within 1 s.
        await setOnline(context, true);
        await expect(item('moon image 1')).toHaveAccessibleName('moon image 1, 1 polygon', { timeout: 1000 });
        await expect(panel.getByText('Needs a connection')).toHaveCount(0);
    });

    test('QA 2026-12-06 BUG 7: offline after an online search, scrolling on says more results need a connection, and scrolling resumes once back online', async ({
        page,
        context,
    }) => {
        const nasa = await mockNasa(context, { moon: { total: 120 } });
        await mockImageProxy(context);
        await completeOneVisit(page);
        await field(page).fill('moon');
        await expect(page.locator('#result-moon-0')).toBeVisible();

        await setOnline(context, false);
        await scrollToEnd(page, 'More results need a connection');
        expect(nasa.requests.filter(request => request.phrase === 'moon' && request.page === 2)).toEqual([]);

        await setOnline(context, true);
        await expect
            .poll(async () => {
                await page
                    .locator('cdk-virtual-scroll-viewport')
                    .evaluate(element => element.scrollTo(0, element.scrollHeight));
                return nasa.requests.filter(request => request.phrase === 'moon' && request.page === 2).length;
            })
            .toBe(1);
        await expect(page.getByText('More results need a connection')).toBeHidden();
    });
});
