import AxeBuilder from '@axe-core/playwright';

import { mockNasa, NasaMock } from './fixtures/nasa';
import {
    drawTriangle,
    EMAIL,
    HISTORY_KEY,
    openDevice,
    openSearch as openSyncSearch,
    returnTo,
    search,
    signedIn,
    signOutFromMenu,
} from './fixtures/sync-journeys';
import { expect, Locator, Page, test } from './fixtures/test';

const STORAGE_KEY = 'nasa-search.annotations.v1';

interface Point {
    readonly x: number;
    readonly y: number;
}

const TRIANGLE: readonly Point[] = [
    { x: 40, y: 40 },
    { x: 140, y: 40 },
    { x: 90, y: 120 },
];

/** An annotated image as the browser profile keeps it: `polygons` closed at the given times. */
interface SeededImage {
    readonly id: string;
    readonly title?: string;
    readonly changedAt: readonly number[];
}

function seed(images: readonly SeededImage[], plain: readonly string[] = []): object {
    return {
        version: 1,
        images: [
            ...images.map(({ id, title }) => ({
                id,
                frameWidth: 400,
                frameHeight: 300,
                ...(title === undefined ? {} : { title }),
            })),
            // Images opened once, whose polygons were all removed: never listed (FR-006).
            ...plain.map(id => ({ id, frameWidth: 400, frameHeight: 300, title: id })),
        ],
        polygons: images.flatMap(({ id, changedAt }) =>
            changedAt.map((at, order) => ({
                id: `${id}-p${order}`,
                imageId: id,
                vertices: TRIANGLE,
                rotation: 0,
                colorIndex: order,
                order,
                createdAt: at,
                changedAt: at,
            })),
        ),
    };
}

/** A: one polygon, B: two, C: three — B changed last, A first (FR-006). */
const THREE: readonly SeededImage[] = [
    { id: 'moon-0', title: 'moon image 0', changedAt: [1_000] },
    { id: 'moon-1', title: 'moon image 1', changedAt: [2_000, 5_000] },
    { id: 'mars-0', title: 'mars image 0', changedAt: [3_000, 3_100, 3_200] },
];

async function open(page: Page, seeded?: object, path = '/search'): Promise<NasaMock> {
    const nasa = await mockNasa(page, { moon: { total: 3 }, mars: { total: 3 } });
    if (seeded) {
        await page.addInitScript(
            ({ key, value }) => {
                if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
            },
            { key: STORAGE_KEY, value: seeded },
        );
    }
    await page.goto(path);
    await expect(page.locator('html[data-app-ready]')).toHaveCount(1);
    return nasa;
}

const control = (page: Page): Locator => page.getByRole('button', { name: 'Images with polygons' });
const panelList = (page: Page): Locator => page.getByRole('listbox', { name: 'Images with polygons' });
const items = (page: Page): Locator => panelList(page).getByRole('option');
const field = (page: Page): Locator => page.getByRole('combobox', { name: /search phrase/i });
const results = (page: Page): Locator => page.getByRole('listbox', { name: /search results/i });
const viewer = (page: Page, title: RegExp | string): Locator => page.getByRole('dialog', { name: title });

/** The item `aria-activedescendant` points at — the focused item of the panel (FR-020). */
async function activeItem(page: Page): Promise<string | null> {
    const id = await panelList(page).getAttribute('aria-activedescendant');
    return id === null ? null : page.locator(`#${id}`).getAttribute('aria-label');
}

interface Stored {
    readonly images: { readonly id: string; readonly title?: string }[];
    readonly polygons: { readonly imageId: string }[];
}

function stored(page: Page): Promise<Stored> {
    return page.evaluate(
        key => JSON.parse(localStorage.getItem(key) ?? '{"images":[],"polygons":[]}') as Stored,
        STORAGE_KEY,
    );
}

async function waitForViewerPicture(dialog: Locator): Promise<void> {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('status')).toBeHidden();
}

test.describe('annotations/annotated-images: see which images have polygons (User Story 1)', () => {
    test('US1-1, FR-006, FR-007: exactly the annotated images, with title, thumbnail and count, most recent change first', async ({
        page,
    }) => {
        const nasa = await open(page, seed(THREE, ['moon-2']));
        await control(page).click();

        await expect(items(page)).toHaveCount(3);
        expect(await items(page).evaluateAll(options => options.map(o => o.getAttribute('aria-label')))).toEqual([
            'moon image 1, 2 polygons',
            'mars image 0, 3 polygons',
            'moon image 0, 1 polygon',
        ]);
        await expect(items(page).first()).toContainText('2 polygons');
        // FR-007, D1: the library's thumbnails, looked up by id.
        await expect(items(page).locator('img')).toHaveCount(3);
        for (const img of await items(page).locator('img').all()) {
            await expect(img).toHaveAttribute('src', /images-assets\.nasa\.gov\/image\/.+~thumb\.jpg$/);
        }
        expect([...nasa.lookups].sort()).toEqual(['mars-0', 'moon-0', 'moon-1']);
        // FR-004: no search was made.
        expect(nasa.requests).toEqual([]);
    });

    test('US1-5, FR-003, FR-009: without annotated images the control is shown with no count and says there are none yet', async ({
        page,
    }) => {
        await open(page);
        await expect(control(page)).toBeVisible();
        await expect(control(page)).toHaveText('');
        await control(page).click();
        await expect(page.getByText('No images with polygons yet')).toBeVisible();
        await expect(page.getByText('Polygons are drawn in an image opened from the results.')).toBeVisible();
    });

    test('US1-3, FR-004: Escape, the control again and a click outside each close the panel', async ({ page }) => {
        await open(page, seed(THREE));
        await control(page).click();
        await expect(panelList(page)).toBeVisible();
        await expect(control(page)).toHaveAttribute('aria-expanded', 'true');
        await page.keyboard.press('Escape');
        await expect(panelList(page)).toBeHidden();
        await expect(control(page)).toBeFocused();
        await expect(control(page)).toHaveAttribute('aria-expanded', 'false');

        await control(page).click();
        await expect(panelList(page)).toBeVisible();
        await control(page).click();
        await expect(panelList(page)).toBeHidden();

        await control(page).click();
        await expect(panelList(page)).toBeVisible();
        await page.mouse.click(5, 300);
        await expect(panelList(page)).toBeHidden();
    });

    test('US1-4, FR-004, FR-005: over shown results, opening and closing the panel changes nothing and searches nothing', async ({
        page,
    }) => {
        const nasa = await open(page, seed(THREE));
        await field(page).fill('moon');
        await expect(results(page).getByRole('option')).toHaveCount(3);
        const before = await results(page).boundingBox();
        await control(page).click();
        await expect(panelList(page)).toBeVisible();
        // Over the page: the panel lies in an overlay pane, out of the page's flow, under the field's row.
        const pane = await panelList(page).evaluate(element => {
            const host = element.closest('.cdk-overlay-pane');
            return host ? getComputedStyle(host).position : 'in flow';
        });
        expect(['absolute', 'fixed']).toContain(pane);
        const row = await page.locator('[data-search-row]').boundingBox();
        const panel = await page.locator('[data-annotated-images-panel]').boundingBox();
        expect(panel && row && panel.y >= row.y + row.height - 1).toBe(true);
        expect(await results(page).boundingBox()).toEqual(before);

        await page.keyboard.press('Escape');
        await expect(field(page)).toHaveValue('moon');
        await expect(results(page).getByRole('option')).toHaveCount(3);
        expect(nasa.requestsFor('moon')).toBe(1);
    });

    test('FR-008, D2: an untitled image reads "Untitled image" until the library names it, and keeps that title', async ({
        page,
    }) => {
        const nasa = await open(page, seed([{ id: 'moon-2', changedAt: [1] }]));
        nasa.setLookup('moon-2', { kind: 'found', title: 'Earthrise from the library', delayMs: 300 });
        await control(page).click();
        await expect(items(page)).toHaveAccessibleName('Untitled image, 1 polygon');
        await expect(items(page)).toHaveAccessibleName('Earthrise from the library, 1 polygon');
        await expect
            .poll(async () => (await stored(page)).images.find(image => image.id === 'moon-2')?.title)
            .toBe('Earthrise from the library');
    });

    test('QA 2026-12-07 re-test SPEC-GAP, FR-008: a saved title of "" is no title — both polygons stay and the library names the image', async ({
        page,
    }) => {
        const nasa = await open(page, seed([{ id: 'moon-2', title: '', changedAt: [1, 2] }]));
        nasa.setLookup('moon-2', { kind: 'found', title: 'Saturn Rings' });
        await control(page).click();
        await expect(items(page)).toHaveAccessibleName('Saturn Rings, 2 polygons');
        await items(page).click();
        const dialog = viewer(page, 'Saturn Rings');
        await waitForViewerPicture(dialog);
        await expect(dialog.getByTestId('count')).toHaveText('2 polygons');
        await expect.poll(async () => (await stored(page)).polygons.length).toBe(2);
    });

    test('FR-008: a lookup that fails leaves "Untitled image" and the placeholder; the item still opens', async ({
        page,
    }) => {
        const nasa = await open(page, seed([{ id: 'moon-2', changedAt: [1] }]));
        nasa.setLookup('moon-2', { kind: 'found', failFirst: [503, 503, 503, 503, 503, 503] });
        await control(page).click();
        await expect(items(page)).toHaveAccessibleName('Untitled image, 1 polygon');
        await expect(items(page).getByTestId('thumbnail-placeholder')).toBeVisible();
        await items(page).click();
        await expect(viewer(page, 'Untitled image')).toBeVisible();
    });
});

test.describe('annotations/annotated-images: open an annotated image from the panel (User Story 2)', () => {
    test('US2-1, US2-2, US2-4, SC-001, SC-002: 20 openings from outside the results show the viewer with every polygon; nothing else moves', async ({
        page,
    }) => {
        test.slow();
        const nasa = await open(page, seed(THREE));
        await field(page).fill('mars');
        await expect(results(page).getByRole('option')).toHaveCount(3);
        await results(page).evaluate(list => (list.scrollTop = 40));
        const scrolled = await results(page).evaluate(list => list.scrollTop);
        const searchesBefore = nasa.requests.length;

        await control(page).click();
        for (let attempt = 0; attempt < 20; attempt++) {
            // SC-001: two activations — the control, then the item.
            const item = items(page).filter({ hasText: 'moon image 1' });
            await item.click();
            const dialog = viewer(page, 'moon image 1');
            await waitForViewerPicture(dialog);
            await expect(dialog).toContainText('2 polygons');
            await dialog.getByRole('button', { name: 'Close the editor' }).click();
            await expect(dialog).toBeHidden();
            // FR-015: the panel stays, the focus is on the chosen item.
            await expect(panelList(page)).toBeFocused();
            await expect.poll(() => activeItem(page)).toBe('moon image 1, 2 polygons');
        }

        expect(nasa.requests.length).toBe(searchesBefore);
        await page.keyboard.press('Escape');
        await expect(field(page)).toHaveValue('mars');
        await expect(results(page).getByRole('option')).toHaveCount(3);
        expect(await results(page).evaluate(list => list.scrollTop)).toBe(scrolled);
    });

    test('QA 2026-12-07 BUG 4, FR-015: Escape the moment the viewer appears closes the viewer only', async ({
        page,
    }) => {
        await open(page, seed(THREE));
        await control(page).focus();
        await page.keyboard.press('Enter');
        await expect(panelList(page)).toBeFocused();
        await page.keyboard.press('ArrowDown');
        await expect.poll(() => activeItem(page)).toBe('mars image 0, 3 polygons');
        await page.keyboard.press('Enter');
        const dialog = viewer(page, 'mars image 0');
        await dialog.waitFor({ state: 'attached' });
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(panelList(page)).toBeVisible();
        await expect(panelList(page)).toBeFocused();
        await expect.poll(() => activeItem(page)).toBe('mars image 0, 3 polygons');
    });

    test('US2-5, FR-013: opening from the panel is no use of any phrase', async ({ page }) => {
        await open(page, seed(THREE));
        await field(page).fill('moon');
        await expect(results(page).getByRole('option')).toHaveCount(3);
        await field(page).fill('mars');
        await expect(results(page).getByRole('option')).toHaveCount(3);
        await expect.poll(() => page.evaluate(key => localStorage.getItem(key) ?? '', HISTORY_KEY)).toContain('mars');
        const history = await page.evaluate(key => localStorage.getItem(key), HISTORY_KEY);

        await control(page).click();
        await items(page).filter({ hasText: 'moon image 0' }).click();
        const dialog = viewer(page, 'moon image 0');
        await waitForViewerPicture(dialog);
        await dialog.getByRole('button', { name: 'Close the editor' }).click();
        await page.waitForTimeout(500);
        expect(await page.evaluate(key => localStorage.getItem(key), HISTORY_KEY)).toBe(history);
    });

    test('US2-6, FR-016: an image the library no longer has shows the viewer error; its polygons and its place stay', async ({
        page,
    }) => {
        const nasa = await open(page, seed(THREE));
        nasa.setLookup('moon-0', { kind: 'missing' });
        await control(page).click();
        await items(page).filter({ hasText: 'moon image 0' }).click();
        const dialog = viewer(page, 'moon image 0');
        await expect(dialog.getByRole('alert')).toContainText('The image could not load.');
        await expect(dialog.getByRole('button', { name: 'Try again' })).toBeVisible();
        await expect(dialog).toContainText('1 polygon');
        await dialog.getByRole('button', { name: 'Close the editor' }).click();
        await expect(items(page)).toHaveCount(3);
        expect((await stored(page)).polygons.filter(p => p.imageId === 'moon-0')).toHaveLength(1);
    });

    test('US2-6, FR-016: the library unreachable — "Try again" asks it again and the picture arrives', async ({
        page,
    }) => {
        const nasa = await open(page, seed(THREE));
        nasa.setLookup('mars-0', { kind: 'found', failFirst: Array.from({ length: 9 }, () => 503) });
        await control(page).click();
        await items(page).filter({ hasText: 'mars image 0' }).click();
        const dialog = viewer(page, 'mars image 0');
        await expect(dialog.getByRole('alert')).toContainText('The image could not load.', { timeout: 10_000 });
        await expect(dialog).toContainText('3 polygons');
        nasa.setLookup('mars-0', { kind: 'found' });
        await dialog.getByRole('button', { name: 'Try again' }).click();
        await waitForViewerPicture(dialog);
        await expect(dialog.getByRole('alert')).toBeHidden();
        await expect(dialog.locator('img')).toHaveAttribute('src', /mars-0~medium\.jpg/);
    });

    test('US2-3, US2-4, SC-004, FR-011: the last polygon deleted in a viewer opened from the panel takes the image off the list; focus moves to the next', async ({
        page,
    }) => {
        await open(page, seed(THREE));
        await control(page).click();
        await items(page).filter({ hasText: 'moon image 1' }).click();
        const dialog = viewer(page, 'moon image 1');
        await waitForViewerPicture(dialog);
        await dialog.getByRole('button', { name: 'Remove all' }).click();
        await page
            .getByRole('dialog', { name: 'Remove every polygon?' })
            .getByRole('button', { name: 'Remove all' })
            .click();
        await expect(dialog).toContainText('0 polygons');
        const closedAt = Date.now();
        await dialog.getByRole('button', { name: 'Close the editor' }).click();

        await expect(items(page)).toHaveCount(2);
        expect(Date.now() - closedAt).toBeLessThan(1_000);
        await expect(panelList(page)).toBeFocused();
        await expect.poll(() => activeItem(page)).toBe('mars image 0, 3 polygons');
    });
});

test.describe('annotations/annotated-images: the panel scrolls inside itself (FR-010)', () => {
    test('QA 2026-12-07 BUG 3: opening the panel adds no page height; wheeling past its end scrolls nothing behind it', async ({
        page,
    }) => {
        const many = Array.from({ length: 60 }, (_, n) => ({
            id: `moon-${n}`,
            title: `moon image ${n}`,
            changedAt: [n + 1],
        }));
        await open(page, seed(many));
        const page$ = (): Promise<{ height: number; y: number }> =>
            page.evaluate(() => ({ height: document.documentElement.scrollHeight, y: scrollY }));
        const before = await page$();
        await control(page).click();
        await expect(items(page).first()).toBeVisible();
        // The live announcer says the count; its element must not lengthen the page.
        await expect(page.locator('[aria-live]').filter({ hasText: '60 images with polygons' })).toHaveCount(1);
        expect((await page$()).height).toBe(before.height);

        const list = panelList(page);
        const box = await list.boundingBox();
        if (!box) throw new Error('the panel is not laid out');
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await list.evaluate(element => element.scrollTo(0, element.scrollHeight));
        await page.mouse.wheel(0, 400);
        await page.waitForTimeout(400);
        expect((await page$()).y).toBe(0);
    });
});

test.describe('annotations/annotated-images: keyboard, screen reader and a narrow screen (User Story 3)', () => {
    test('US3-1, US3-2, SC-006, FR-020: the whole journey with the keyboard alone', async ({ page }) => {
        await open(page, seed(THREE));
        await field(page).fill('moon');
        await expect(results(page).getByRole('option')).toHaveCount(3);
        await field(page).focus();
        await page.keyboard.press('Escape');
        await page.keyboard.press('Tab');
        await expect(page.getByRole('button', { name: 'Clear history' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(control(page)).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(panelList(page)).toBeFocused();
        await expect.poll(() => activeItem(page)).toBe('moon image 1, 2 polygons');

        await page.keyboard.press('ArrowDown');
        await expect.poll(() => activeItem(page)).toBe('mars image 0, 3 polygons');
        await page.keyboard.press('End');
        await expect.poll(() => activeItem(page)).toBe('moon image 0, 1 polygon');
        await page.keyboard.press('Home');
        await expect.poll(() => activeItem(page)).toBe('moon image 1, 2 polygons');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Space');
        const dialog = viewer(page, 'mars image 0');
        await waitForViewerPicture(dialog);
        // The viewer takes the focus once its opening animation is over (polygon-editor FR-004).
        await expect(dialog.getByRole('application', { name: /polygon editor/i })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(panelList(page)).toBeFocused();
        await expect.poll(() => activeItem(page)).toBe('mars image 0, 3 polygons');

        await page.keyboard.press('Escape');
        await expect(panelList(page)).toBeHidden();
        await expect(control(page)).toBeFocused();
        await page.keyboard.press('Space');
        await expect(panelList(page)).toBeFocused();
        // FR-020: Tab out of the panel closes it.
        await page.keyboard.press('Tab');
        await expect(panelList(page)).toBeHidden();
    });

    test('US3-3, SC-006, FR-021: the control names its panel and state; the panel passes an accessibility audit', async ({
        page,
    }) => {
        await open(page, seed(THREE));
        await expect(control(page)).toHaveAttribute('aria-expanded', 'false');
        await control(page).click();
        await expect(control(page)).toHaveAttribute('aria-expanded', 'true');
        await expect(control(page)).toHaveAttribute('aria-controls', 'annotated-images-panel');
        await expect(page.locator('#annotated-images-panel')).toBeVisible();
        await expect(page.locator('[aria-live]').filter({ hasText: '3 images with polygons' })).toHaveCount(1);
        const audit = await new AxeBuilder({ page }).analyze();
        const serious = audit.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
        expect(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);
    });

    for (const withHistory of [true, false]) {
        test(`US3-4, SC-007, FR-005, FR-022: at 360 px ${withHistory ? 'with' : 'without'} "Clear history", one row, the panel fits and nothing scrolls sideways`, async ({
            page,
        }) => {
            await page.setViewportSize({ width: 360, height: 740 });
            await open(page, seed(THREE));
            if (withHistory) {
                await field(page).fill('moon');
                await expect(page.getByRole('button', { name: 'Clear history' })).toBeVisible();
            }
            const boxes = async (): Promise<{ x: number; y: number; width: number; height: number }[]> => {
                const found = [await field(page).boundingBox(), await control(page).boundingBox()];
                return found.filter((box): box is NonNullable<typeof box> => box !== null);
            };
            const [fieldBox, controlBox] = await boxes();
            expect(fieldBox && controlBox).toBeTruthy();
            if (!fieldBox || !controlBox) return;
            // One row: the control sits beside the field, which stays the widest.
            expect(Math.abs(fieldBox.y + fieldBox.height / 2 - (controlBox.y + controlBox.height / 2))).toBeLessThan(
                fieldBox.height / 2,
            );
            expect(fieldBox.width).toBeGreaterThan(controlBox.width * 3);
            const sideways = (): Promise<boolean> =>
                page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
            expect(await sideways()).toBe(false);

            await control(page).click();
            await expect(panelList(page)).toBeVisible();
            const panel = await page.locator('[data-annotated-images-panel]').boundingBox();
            expect(panel && panel.x >= 0 && panel.x + panel.width <= 360).toBe(true);
            expect(await sideways()).toBe(false);
            expect(await control(page).boundingBox()).toEqual(controlBox);
        });
    }
});

test.describe("annotations/annotated-images: signed in, the account's images (User Story 4)", () => {
    test('US4-1, FR-017, FR-018: an image annotated on another device is listed with its title and thumbnail, and opens with its polygons', async ({
        page,
        account,
        browser,
        syncServer,
        baseURL,
    }) => {
        signedIn(account);
        const other = await openDevice(browser, syncServer, baseURL);
        await openSyncSearch(other.page);
        await drawTriangle(other.page, 1);
        await expect.poll(() => syncServer.polygons(EMAIL)).toHaveLength(1);
        await other.context.close();

        const nasa = await open(page);
        await control(page).click();
        await expect(items(page)).toHaveAccessibleName('moon image 1, 1 polygon');
        await expect(items(page).locator('img')).toHaveAttribute('src', /moon-1~thumb\.jpg$/);
        await items(page).click();
        const dialog = viewer(page, 'moon image 1');
        await waitForViewerPicture(dialog);
        await expect(dialog).toContainText('1 polygon');
        expect(nasa.requests).toEqual([]);
    });

    test("US4-2, FR-017: after signing out the panel lists none of the account's images", async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        await openSyncSearch(page);
        await drawTriangle(page, 0);
        await expect.poll(() => syncServer.polygons(EMAIL)).toHaveLength(1);
        await control(page).click();
        await expect(items(page)).toHaveCount(1);
        await page.keyboard.press('Escape');

        await signOutFromMenu(page);
        await expect(page.getByRole('banner').getByRole('button', { name: /^Account:/ })).toHaveAccessibleName(
            'Account: not signed in',
        );
        await control(page).click();
        await expect(page.getByText('No images with polygons yet')).toBeVisible();
    });

    test("US4-3, FR-017: after the session expired the panel shows none of that account's images", async ({
        page,
        account,
        syncServer,
    }) => {
        signedIn(account);
        await openSyncSearch(page);
        await drawTriangle(page, 0);
        await expect.poll(() => syncServer.polygons(EMAIL)).toHaveLength(1);

        account.loseSession('auth.session-expired');
        await search(page, 'mars');
        await expect(page.getByRole('banner').getByRole('button', { name: /^Sync:/ })).toHaveAccessibleName(
            'Sync: Sync paused — sign in again',
        );
        await control(page).click();
        await expect(page.getByText('No images with polygons yet')).toBeVisible();
    });

    test('US4-4, FR-011, SC-004: a change from another device while the panel is open shows within 1 s; the focused item keeps the focus', async ({
        page,
        account,
        browser,
        syncServer,
        baseURL,
    }) => {
        signedIn(account);
        await openSyncSearch(page);
        await drawTriangle(page, 0);
        await drawTriangle(page, 2);
        await expect.poll(() => syncServer.polygons(EMAIL)).toHaveLength(2);
        await control(page).click();
        await expect(items(page)).toHaveCount(2);
        await page.keyboard.press('End');
        await expect.poll(() => activeItem(page)).toBe('moon image 0, 1 polygon');

        const other = await openDevice(browser, syncServer, baseURL);
        await openSyncSearch(other.page);
        await drawTriangle(other.page, 1);
        await expect.poll(() => syncServer.polygons(EMAIL)).toHaveLength(3);
        await other.context.close();

        await returnTo(page);
        await expect(items(page)).toHaveCount(3, { timeout: 5_000 });
        await expect(panelList(page)).toBeFocused();
        await expect.poll(() => activeItem(page)).toBe('moon image 0, 1 polygon');
    });
});
