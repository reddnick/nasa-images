import AxeBuilder from '@axe-core/playwright';

import { mockNasa, PhraseFixture, VIEWER_IMAGE } from './fixtures/nasa';
import { expect, Locator, Page, test } from './fixtures/test';

const STORAGE_KEY = 'nasa-search.annotations.v1';
const IMAGE_ID = 'moon-0';

interface Point {
    readonly x: number;
    readonly y: number;
}

interface StoredPolygon {
    readonly id: string;
    readonly imageId: string;
    readonly vertices: readonly Point[];
    readonly rotation: number;
    readonly colorIndex: number;
    readonly order: number;
}

const TRIANGLE: readonly Point[] = [
    { x: 40, y: 40 },
    { x: 140, y: 40 },
    { x: 90, y: 120 },
];
const SQUARE: readonly Point[] = [
    { x: 200, y: 60 },
    { x: 300, y: 60 },
    { x: 300, y: 160 },
    { x: 200, y: 160 },
];
const PENTAGON: readonly Point[] = [
    { x: 100, y: 180 },
    { x: 160, y: 200 },
    { x: 150, y: 270 },
    { x: 80, y: 270 },
    { x: 60, y: 210 },
];

/** Inside the unrotated SQUARE, outside it once it is turned by 0.6 rad around its centre. */
const CORNER: Point = { x: 205, y: 65 };

const seeded = (vertices: readonly Point[] = SQUARE): object => ({
    version: 1,
    images: [{ id: IMAGE_ID, frameWidth: VIEWER_IMAGE.width, frameHeight: VIEWER_IMAGE.height }],
    polygons: [{ id: 'seeded', imageId: IMAGE_ID, vertices, rotation: 0, colorIndex: 0, order: 0, createdAt: 1 }],
});

async function openSearch(page: Page, seed?: object, picture: Omit<PhraseFixture, 'total'> = {}): Promise<void> {
    await mockNasa(page, { moon: { total: 3, ...picture } });
    if (seed) {
        await page.addInitScript(
            ({ key, value }) => {
                if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
            },
            { key: STORAGE_KEY, value: seed },
        );
    }
    await page.goto('/search');
    await page.getByRole('combobox', { name: /search phrase/i }).fill('moon');
    await expect(page.locator(`#result-${IMAGE_ID}`)).toBeVisible();
}

const dialog = (page: Page): Locator => page.getByRole('dialog', { name: /moon image 0/i });
const canvas = (page: Page): Locator => dialog(page).getByRole('application', { name: /polygon editor/i });

/**
 * The dialog fades and scales in from 80 %; positions are only meaningful once that is over. Material's
 * `mdc-dialog--opening` class cannot tell: a 150 ms timer removes it, started before the frame that adds
 * it and starts the transition, so under load the class is either not there yet or gone mid-scale
 * (2026-12-05). The surface's own style can: no transform and no transition left.
 */
async function opened(page: Page): Promise<void> {
    await expect(dialog(page)).toBeVisible();
    await expect
        .poll(() =>
            page.locator('.mat-mdc-dialog-inner-container').evaluate(inner => {
                const surface = inner.querySelector('.mat-mdc-dialog-surface');
                if (!surface) return false;
                const isRunning = [inner, surface].some(element => element.getAnimations().length > 0);
                return (
                    !isRunning &&
                    getComputedStyle(inner).opacity === '1' &&
                    getComputedStyle(surface).transform === 'none'
                );
            }),
        )
        .toBe(true);
}

/**
 * The canvas sizes its backing store to its box once it has measured itself, in the frame it first
 * draws; until then it has no scale and a press on it is ignored (a user cannot press it before that
 * frame is shown, a test can). 300 × 150 is the size of a canvas that has not drawn yet.
 */
async function measured(surface: Locator): Promise<void> {
    await expect
        .poll(() =>
            surface.evaluate(element => {
                if (!(element instanceof HTMLCanvasElement)) return false;
                const box = element.getBoundingClientRect();
                return (
                    Math.abs(element.width - box.width * devicePixelRatio) <= 1 &&
                    Math.abs(element.height - box.height * devicePixelRatio) <= 1
                );
            }),
        )
        .toBe(true);
}

/**
 * Opens the editor on the first result and waits for the picture, for the dialog to stop scaling in and
 * for the canvas to measure itself — clicks placed before that land scaled towards the centre or are
 * ignored (flaky under load, 2026-12-05). With `polygons`, it also waits until the stored polygons are
 * drawn in the editor.
 */
async function openEditor(page: Page, polygons?: number): Promise<Locator> {
    await page.locator(`#result-${IMAGE_ID}`).click();
    await opened(page);
    await expect(dialog(page).getByRole('status')).toBeHidden();
    if (polygons !== undefined) {
        await expect(dialog(page).getByTestId('count')).toHaveText(
            polygons === 1 ? '1 polygon' : `${polygons} polygons`,
        );
    }
    const surface = canvas(page);
    await measured(surface);
    return surface;
}

/** Clicks land on whole or half screen pixels, so a point comes back within a fraction of an image pixel. */
function expectNear(actual: readonly Point[] | undefined, expected: readonly Point[], tolerance = 1): void {
    expect(actual).toHaveLength(expected.length);
    actual?.forEach((point, index) => {
        expect(Math.abs(point.x - (expected[index]?.x ?? NaN))).toBeLessThanOrEqual(tolerance);
        expect(Math.abs(point.y - (expected[index]?.y ?? NaN))).toBeLessThanOrEqual(tolerance);
    });
}

/** Where an image pixel is on the screen right now. */
async function onScreen(surface: Locator, point: Point): Promise<Point> {
    const box = await surface.boundingBox();
    if (!box) throw new Error('the canvas is not laid out');
    const scale = box.width / VIEWER_IMAGE.width;
    return { x: box.x + point.x * scale, y: box.y + point.y * scale };
}

async function clickAt(page: Page, surface: Locator, point: Point): Promise<void> {
    const at = await onScreen(surface, point);
    await page.mouse.click(at.x, at.y);
}

async function drawPolygon(
    page: Page,
    surface: Locator,
    points: readonly Point[],
    close: 'first' | 'enter' | 'double',
): Promise<void> {
    for (const [index, point] of points.entries()) {
        if (close === 'double' && index === points.length - 1) {
            const at = await onScreen(surface, point);
            await page.mouse.dblclick(at.x, at.y);
            return;
        }
        await clickAt(page, surface, point);
    }
    if (close === 'first' && points[0]) await clickAt(page, surface, points[0]);
    if (close === 'enter') await page.keyboard.press('Enter');
}

/** The alpha of the canvas at an image pixel: > 0 where a polygon is painted. The canvas is never tainted. */
async function paintedAt(surface: Locator, point: Point): Promise<number> {
    return surface.evaluate(
        (element, { at, width }) => {
            const target = element as HTMLCanvasElement;
            const scale = target.width / width;
            const pixel = target
                .getContext('2d')
                ?.getImageData(Math.round(at.x * scale), Math.round(at.y * scale), 1, 1);
            return pixel?.data[3] ?? 0;
        },
        { at: point, width: VIEWER_IMAGE.width },
    );
}

function stored(page: Page): Promise<StoredPolygon[]> {
    return page.evaluate((key: string) => {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as { polygons: StoredPolygon[] }).polygons : [];
    }, STORAGE_KEY);
}

const centre = (points: readonly Point[]): Point => ({
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

/** SC-008: holds the picture back, then checks the reserved area neither moves nor resizes when it arrives. */
async function expectNoShiftWhenThePictureArrives(
    page: Page,
    picture: { readonly width: number; readonly height: number },
): Promise<void> {
    await page.route('**/*~medium*', async route => {
        await new Promise(resolve => setTimeout(resolve, 600));
        await route.fallback();
    });
    await page.evaluate(() => {
        const shifts: number[] = [];
        new PerformanceObserver(list => {
            for (const entry of list.getEntries()) shifts.push((entry as PerformanceEntry & { value: number }).value);
        }).observe({ type: 'layout-shift' });
        (window as unknown as { shifts: number[] }).shifts = shifts;
    });
    await page.locator(`#result-${IMAGE_ID}`).click();
    // Layout sizes and layout shifts ignore the opening scale: no need to wait for it, and the picture
    // is held back only so long.
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('status')).toBeVisible();
    const figure = dialog(page).locator('figure');
    // Layout size, not the painted box: transforms of the dialog's animation do not count.
    const size = (): Promise<{ width: number; height: number }> =>
        figure.evaluate(element => ({ width: element.clientWidth, height: element.clientHeight }));
    const before = await size();
    // Opening the dialog may shift the page behind it (scroll blocking); the spec counts what follows.
    await page.evaluate(() => {
        (window as unknown as { shifts: number[] }).shifts.length = 0;
    });
    await expect(dialog(page).getByRole('status')).toBeHidden();
    expect(await size()).toEqual(before);
    // `clientWidth` / `clientHeight` are whole pixels, so the ratio holds within one.
    expect(Math.abs(before.height - (before.width * picture.height) / picture.width)).toBeLessThanOrEqual(1);
    const shifts = await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts);
    expect(shifts.reduce((sum, value) => sum + value, 0)).toBeLessThan(0.01);
}

test.describe('polygon editor', () => {
    test('SC-001, FR-006, FR-007, FR-010: the three reference shapes, closed three ways, each in its own colour', async ({
        page,
    }) => {
        await openSearch(page);
        const surface = await openEditor(page);
        await drawPolygon(page, surface, TRIANGLE, 'first');
        await drawPolygon(page, surface, SQUARE, 'enter');
        await drawPolygon(page, surface, PENTAGON, 'double');

        await expect.poll(async () => (await stored(page)).map(p => p.vertices.length)).toEqual([3, 4, 5]);
        const polygons = await stored(page);
        expect(new Set(polygons.map(p => p.colorIndex)).size).toBe(3);
        expect(polygons.every(p => p.imageId === IMAGE_ID)).toBe(true);
        expectNear(polygons[0]?.vertices, TRIANGLE);
        await expect(dialog(page).getByText('3 polygons')).toBeVisible();
        await expect.poll(() => paintedAt(surface, centre(SQUARE))).toBeGreaterThan(0);
    });

    test('FR-007 (changed 2026-12-03): a second point near the only one is a point, and the three-points hint goes with the next point', async ({
        page,
    }) => {
        await openSearch(page);
        const surface = await openEditor(page);
        const hint = dialog(page).getByTestId('hint');
        const first = await onScreen(surface, TRIANGLE[0] ?? { x: 0, y: 0 });
        await page.mouse.click(first.x, first.y);
        await page.mouse.click(first.x + 6, first.y); // beyond the 4 px minimum, within the 8 px close tolerance
        await expect(hint).not.toContainText('three points');
        await page.keyboard.press('Enter');
        await expect(hint).toContainText('A polygon needs at least three points');
        await clickAt(page, surface, TRIANGLE[2] ?? { x: 0, y: 0 });
        await expect(hint).not.toContainText('three points');
        await page.mouse.click(first.x, first.y + 1);
        await expect.poll(async () => (await stored(page)).map(p => p.vertices.length)).toEqual([3]);
    });

    test('FR-007 (changed 2026-12-04): with two points a click on the first adds nothing and shows the three-points hint', async ({
        page,
    }) => {
        await openSearch(page);
        const surface = await openEditor(page);
        const hint = dialog(page).getByTestId('hint');
        const first = await onScreen(surface, TRIANGLE[0] ?? { x: 0, y: 0 });
        await page.mouse.click(first.x, first.y);
        await clickAt(page, surface, TRIANGLE[1] ?? { x: 0, y: 0 });
        await page.mouse.click(first.x + 5, first.y); // within the 8 px close tolerance
        await expect(hint).toContainText('A polygon needs at least three points');
        await clickAt(page, surface, TRIANGLE[2] ?? { x: 0, y: 0 });
        await expect(hint).not.toContainText('three points');
        await page.mouse.click(first.x, first.y);
        await expect.poll(async () => (await stored(page)).map(p => p.vertices.length)).toEqual([3]);
        expectNear((await stored(page))[0]?.vertices, TRIANGLE);
    });

    test('FR-029 (changed 2026-12-07): the hint line says how to finish a polygon, and while drawing what ends the draft', async ({
        page,
    }) => {
        await openSearch(page);
        const surface = await openEditor(page);
        const hint = dialog(page).getByTestId('hint');
        await expect(hint).toContainText('Enter, a double-click or the first point finishes the polygon');
        await expect(hint).toContainText('saved at once');
        await clickAt(page, surface, TRIANGLE[0] ?? { x: 0, y: 0 });
        await expect(hint).toHaveText('Add at least 3 points · Escape discards');
        await clickAt(page, surface, TRIANGLE[1] ?? { x: 0, y: 0 });
        await clickAt(page, surface, TRIANGLE[2] ?? { x: 0, y: 0 });
        await expect(hint).toHaveText('Enter or the first point finishes this polygon · Escape discards it');
        await page.keyboard.press('Enter');
        await expect.poll(async () => (await stored(page)).map(p => p.vertices.length)).toEqual([3]);
        await expect(hint).toContainText('saved at once');
    });

    test('FR-004, FR-009 (changed 2026-12-03): the first Escape drops a draft and keeps the editor; the second closes it and the focus goes back', async ({
        page,
    }) => {
        await openSearch(page);
        const surface = await openEditor(page);
        await clickAt(page, surface, TRIANGLE[0] ?? { x: 0, y: 0 });
        await clickAt(page, surface, TRIANGLE[1] ?? { x: 0, y: 0 });
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toBeHidden();
        expect(await stored(page)).toEqual([]);
        await expect(page.getByRole('listbox', { name: /results/i })).toBeFocused();
    });

    test('FR-005: closing the viewer drops the unfinished polygon and keeps the closed ones', async ({ page }) => {
        await openSearch(page);
        let surface = await openEditor(page);
        await drawPolygon(page, surface, TRIANGLE, 'first');
        await expect.poll(async () => (await stored(page)).map(p => p.vertices.length)).toEqual([3]);
        const draftStart = SQUARE[0] ?? { x: 0, y: 0 };
        await clickAt(page, surface, draftStart);
        await clickAt(page, surface, SQUARE[2] ?? { x: 0, y: 0 });
        await expect.poll(() => paintedAt(surface, draftStart)).toBeGreaterThan(0); // the draft's vertex dot
        await dialog(page).getByRole('button', { name: 'Close the editor' }).click();
        await expect(dialog(page)).toBeHidden();

        surface = await openEditor(page);
        await expect.poll(() => paintedAt(surface, centre(TRIANGLE))).toBeGreaterThan(0);
        expect(await paintedAt(surface, draftStart)).toBe(0);
        const polygons = await stored(page);
        expect(polygons).toHaveLength(1);
        expectNear(polygons[0]?.vertices, TRIANGLE);
        await expect(dialog(page).getByTestId('count')).toHaveText('1 polygon');
    });

    test('QA re-test BUG-1 (FR-004): Escape closes the viewer even while a polygon is selected', async ({ page }) => {
        await openSearch(page, seeded());
        const surface = await openEditor(page, 1);
        await clickAt(page, surface, centre(SQUARE));
        await expect(dialog(page).getByRole('button', { name: 'Delete selected' })).toBeEnabled();
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toBeHidden();
        await expect(page.getByRole('listbox', { name: /results/i })).toBeFocused();
    });

    test('SC-002, SC-006: closing, reopening and reloading keep every vertex where it was left', async ({ page }) => {
        await openSearch(page);
        let surface = await openEditor(page);
        await drawPolygon(page, surface, SQUARE, 'enter');
        await expect.poll(async () => (await stored(page)).length).toBe(1);
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toBeHidden();

        const left = (await stored(page))[0]?.vertices ?? [];
        expectNear(left, SQUARE);

        surface = await openEditor(page);
        await expect.poll(() => paintedAt(surface, centre(SQUARE))).toBeGreaterThan(0);
        expect((await stored(page))[0]?.vertices).toEqual(left);

        await page.reload();
        await page.getByRole('combobox', { name: /search phrase/i }).fill('moon');
        surface = await openEditor(page);
        await expect.poll(() => paintedAt(surface, centre(SQUARE))).toBeGreaterThan(0);
        expect((await stored(page))[0]?.vertices).toEqual(left);
    });

    test('SC-003, FR-024: from 1 280 to 600 px wide, a turned polygon stays over the same point of the picture', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await openSearch(page, {
            ...seeded(),
            polygons: [{ ...(seeded() as { polygons: object[] }).polygons[0], rotation: 0.6 }],
        });
        const surface = await openEditor(page, 1);
        const middle = centre(SQUARE);
        await expect.poll(() => paintedAt(surface, middle)).toBeGreaterThan(0);
        expect(await paintedAt(surface, CORNER)).toBe(0);
        const wide = await surface.boundingBox();

        await page.setViewportSize({ width: 600, height: 900 });
        await expect.poll(async () => (await surface.boundingBox())?.width).toBeLessThan(wide?.width ?? 0);
        await expect.poll(() => paintedAt(surface, middle)).toBeGreaterThan(0);
        // A corner of the unrotated square lies outside the turned one: unpainted at either width.
        expect(await paintedAt(surface, CORNER)).toBe(0);
        expect((await stored(page))[0]?.vertices).toEqual(SQUARE);
    });

    test('SC-005, FR-020, FR-021: turning a polygon by its handle keeps its centre and shows the angle', async ({
        page,
    }) => {
        await openSearch(page, seeded());
        const surface = await openEditor(page, 1);
        const middle = centre(SQUARE);
        const unselected = await surface.boundingBox();
        await clickAt(page, surface, middle);
        await expect(dialog(page).getByText('0°')).toBeVisible();
        // FR-002 (e2e finding on a phone): selecting changes the toolbar, never the picture's place.
        expect(await surface.boundingBox()).toEqual(unselected);
        const centreOnScreen = await onScreen(surface, middle);
        // The handle is 40 displayed px above the centre; dragging it a quarter turn clockwise.
        await page.mouse.move(centreOnScreen.x, centreOnScreen.y - 40);
        await page.mouse.down();
        await page.mouse.move(centreOnScreen.x + 28, centreOnScreen.y - 28, { steps: 4 });
        await page.mouse.move(centreOnScreen.x + 40, centreOnScreen.y, { steps: 4 });
        await page.keyboard.down('Shift');
        await page.mouse.move(centreOnScreen.x + 41, centreOnScreen.y + 1, { steps: 2 });
        await expect(dialog(page).getByText('90°')).toBeVisible();
        await page.mouse.up();
        await page.keyboard.up('Shift');

        await expect.poll(async () => (await stored(page))[0]?.rotation ?? 0).toBeCloseTo(Math.PI / 2, 6);
        expect((await stored(page))[0]?.vertices).toEqual(SQUARE);
        expect(await paintedAt(surface, middle)).toBeGreaterThan(0);
    });

    test('QA re-test 2 (FR-020): a polygon near the top edge turns by its handle, which sits below the centre there', async ({
        page,
    }) => {
        const nearTop: readonly Point[] = [
            { x: 200, y: 4 },
            { x: 260, y: 4 },
            { x: 230, y: 30 },
        ];
        await openSearch(page, seeded(nearTop));
        const surface = await openEditor(page, 1);
        const middle = centre(nearTop);
        await clickAt(page, surface, middle);
        await expect(dialog(page).getByText('0°')).toBeVisible();
        const at = await onScreen(surface, middle);
        // No room above: the handle hangs 40 displayed px below the centre; a quarter turn from there.
        await page.mouse.move(at.x, at.y + 40);
        await page.mouse.down();
        await page.mouse.move(at.x - 28, at.y + 28, { steps: 4 });
        await page.mouse.move(at.x - 40, at.y, { steps: 4 });
        await page.mouse.up();
        await expect.poll(async () => Math.abs((await stored(page))[0]?.rotation ?? 0)).toBeGreaterThan(1);
        expect((await stored(page))[0]?.vertices).toEqual(nearTop);
    });

    test('FR-018, FR-019: dragging moves the top polygon and stops at the edge of the picture', async ({ page }) => {
        await openSearch(page, seeded());
        const surface = await openEditor(page, 1);
        const from = await onScreen(surface, centre(SQUARE));
        const far = await onScreen(surface, { x: 900, y: 150 });
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(far.x, far.y, { steps: 6 });
        await page.mouse.up();
        await expect
            .poll(async () => Math.max(...((await stored(page))[0]?.vertices.map(v => v.x) ?? [0])))
            .toBe(VIEWER_IMAGE.width);
    });

    test('FR-003: a picture that fails offers Try again, and the polygons stay', async ({ page }) => {
        let failures = 1;
        await openSearch(page, seeded());
        await page.route('**/*~medium*', async route => {
            if (failures-- > 0) return route.abort('failed');
            return route.fallback();
        });
        await page.locator(`#result-${IMAGE_ID}`).click();
        await opened(page);
        const alert = dialog(page).getByRole('alert');
        await expect(alert).toContainText(/could not load/i);
        await alert.getByRole('button', { name: /try again/i }).click();
        await expect(alert).toBeHidden();
        await expect(dialog(page).getByRole('status')).toBeHidden();
        await expect.poll(() => paintedAt(canvas(page), centre(SQUARE))).toBeGreaterThan(0);
    });

    test('SC-008, FR-002: the picture area has its final size before the picture arrives — no layout shift', async ({
        page,
    }) => {
        await openSearch(page);
        await expectNoShiftWhenThePictureArrives(page, VIEWER_IMAGE);
    });

    test('FR-002 (changed 2026-12-03): preview dimensions count as known — a picture sized only on its preview opens with no layout shift', async ({
        page,
    }) => {
        const picture = { width: 300, height: 400 };
        await openSearch(page, undefined, { image: picture, sizedOnlyOnPreview: true });
        await expectNoShiftWhenThePictureArrives(page, picture);
    });

    test('SC-007, FR-031: open, select, nudge, rotate, delete and close with the keyboard alone; no serious accessibility violation', async ({
        page,
    }) => {
        await openSearch(page, seeded());
        await page.getByRole('combobox', { name: /search phrase/i }).focus();
        await page.keyboard.press('Escape');
        await page.keyboard.press('ArrowDown');
        await expect(page.getByRole('listbox', { name: /results/i })).toBeFocused();
        await page.keyboard.press('Enter');
        await opened(page);
        await expect(canvas(page)).toBeFocused();
        await expect(dialog(page).getByRole('status')).toBeHidden();
        await measured(canvas(page)); // an arrow key before then is ignored, as a press is (the nudge flake, 2026-12-04)

        const audit = await new AxeBuilder({ page }).include('mat-dialog-container').analyze();
        const serious = audit.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
        expect(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`)).toEqual([]);

        await page.keyboard.press('Space');
        await expect(dialog(page).getByText('0°')).toBeVisible();
        await page.keyboard.down('Shift');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press(']');
        await page.keyboard.up('Shift');
        await expect.poll(async () => (await stored(page))[0]?.vertices[0]).toEqual({ x: 210, y: 60 });
        await expect.poll(async () => (await stored(page))[0]?.rotation ?? 0).toBeCloseTo(Math.PI / 12, 6);

        await page.keyboard.press('Delete');
        await expect.poll(() => stored(page)).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(dialog(page)).toBeHidden();
        await expect(page.getByRole('listbox', { name: /results/i })).toBeFocused();
    });
});

test.describe('polygon editor on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('SC-007, FR-030: a finger draws on a phone-sized window, and the canvas never lets the page scroll', async ({
        page,
    }) => {
        await openSearch(page);
        const surface = await openEditor(page);
        expect(await surface.evaluate(element => getComputedStyle(element).touchAction)).toBe('none');
        for (const point of [...TRIANGLE, TRIANGLE[0] ?? { x: 0, y: 0 }]) {
            const at = await onScreen(surface, point);
            await page.touchscreen.tap(at.x, at.y);
        }
        await expect.poll(async () => (await stored(page)).map(p => p.vertices.length)).toEqual([3]);
    });
});

test.describe('polygon editor size (QA 2026-12-03)', () => {
    async function rect(
        page: Page,
        selector: string,
    ): Promise<{ x: number; y: number; right: number; bottom: number }> {
        return page
            .locator(selector)
            .first()
            .evaluate(element => {
                const r = element.getBoundingClientRect();
                return { x: r.x, y: r.y, right: r.right, bottom: r.bottom };
            });
    }

    test('QA BUG-1 (FR-001, FR-029): on a short window the whole viewer fits — the hint and the controls too', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 1280, height: 560 });
        await openSearch(page);
        await openEditor(page);
        const dialogBox = await rect(page, 'mat-dialog-container');
        const removeAll = await rect(page, 'app-editor-toolbar button:last-child');
        expect(dialogBox.bottom).toBeLessThanOrEqual(560);
        expect(removeAll.bottom).toBeLessThanOrEqual(560);
        const figure = await dialog(page)
            .locator('figure')
            .evaluate(e => ({ w: e.clientWidth, h: e.clientHeight }));
        expect(figure.h).toBeCloseTo((figure.w * VIEWER_IMAGE.height) / VIEWER_IMAGE.width, 0);
    });

    test('QA BUG-1: a tall picture on a phone fits with its controls', async ({ page }) => {
        await page.setViewportSize({ width: 412, height: 700 });
        await openSearch(page, undefined, { image: { width: 486, height: 640 } });
        await openEditor(page);
        expect((await rect(page, 'app-editor-toolbar button:last-child')).bottom).toBeLessThanOrEqual(700);
    });

    test('QA BUG-4 (FR-001): a wide picture grows to the width of a wide window', async ({ page }) => {
        await page.setViewportSize({ width: 1600, height: 700 });
        await openSearch(page, undefined, { image: { width: 2160, height: 630 } });
        await openEditor(page);
        const width = await dialog(page)
            .locator('figure')
            .evaluate(e => e.clientWidth);
        expect(width).toBeGreaterThan(1400);
        expect((await rect(page, 'mat-dialog-container')).bottom).toBeLessThanOrEqual(700);
    });

    test('QA BUG-5 (Edge Cases): below 360 px the viewer is full-screen and the title clears the close button', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 340, height: 740 });
        await openSearch(page);
        await openEditor(page);
        const box = await rect(page, 'mat-dialog-container');
        expect(box.x).toBeCloseTo(0, 0);
        expect(box.y).toBeCloseTo(0, 0);
        expect(box.right).toBeCloseTo(340, 0);
        const title = await dialog(page)
            .locator('h2')
            .evaluate(element => {
                const range = document.createRange();
                range.selectNodeContents(element);
                return range.getBoundingClientRect().right;
            });
        const close = await rect(page, 'button[aria-label="Close the editor"]');
        expect(title).toBeLessThanOrEqual(close.x);
    });
});
