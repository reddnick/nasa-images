import { mockNasa } from '../fixtures/nasa';
import { expect, Locator, Page, test } from '../fixtures/test';

import { APP_READY, holdMain } from './app-scripts';

type Box = { x: number; y: number; width: number; height: number } | null;

const title = (page: Page): Locator => page.getByRole('link', { name: 'NASA Image Search' });
const field = (page: Page): Locator => page.getByRole('combobox', { name: 'Search phrase' });
const hint = (page: Page): Locator => page.getByText('Search the NASA image library');
const imagesControl = (page: Page): Locator => page.getByRole('button', { name: 'Images with polygons' });

/** Annotated-images: one polygon on a titled image, as the browser profile keeps it. */
const ANNOTATED = {
    version: 1,
    images: [{ id: 'moon-0', frameWidth: 400, frameHeight: 300, title: 'Secret title of an annotated image' }],
    polygons: [
        {
            id: 'p1',
            imageId: 'moon-0',
            vertices: [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 5, y: 8 },
            ],
            rotation: 0,
            colorIndex: 0,
            order: 0,
            createdAt: 1,
        },
    ],
};

/** Hydration's own errors (NG05xx) say the page the app took over was not the page it would draw. */
function hydrationErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('console', message => {
        if (/NG05\d\d/.test(message.text())) errors.push(message.text());
    });
    page.on('pageerror', error => {
        if (/NG05\d\d/.test(error.message)) errors.push(error.message);
    });
    return errors;
}

/** Opens the prebuilt search page with `main` held back; the page is shown, the app is not running. */
async function openHeld(page: Page): Promise<{ release: () => Promise<void> }> {
    const held = await holdMain(page);
    // `main` is a module script: the document's load events wait for it, the paint does not.
    await page.goto('/search', { waitUntil: 'commit' });
    await expect(field(page)).toBeVisible();
    await expect(page.locator(APP_READY)).toHaveCount(0);
    return {
        release: async () => {
            held.release();
            await expect(page.locator(APP_READY)).toHaveCount(1);
        },
    };
}

test.describe('platform/prerender: the app takes over the shown page (User Story 2)', () => {
    test('FR-008: the title, the field and the hint keep their boxes at takeover', async ({ page }) => {
        const errors = hydrationErrors(page);
        await mockNasa(page, {});
        const { release } = await openHeld(page);
        const before: Box[] = [
            await title(page).boundingBox(),
            await field(page).boundingBox(),
            await hint(page).boundingBox(),
        ];

        await release();

        const after: Box[] = [
            await title(page).boundingBox(),
            await field(page).boundingBox(),
            await hint(page).boundingBox(),
        ];
        expect(after).toEqual(before);
        await expect(field(page)).toBeFocused();
        expect(errors).toEqual([]);
    });

    for (const device of ['with annotated images', 'without annotated images'] as const) {
        test(`annotated-images FR-024, SC-005: "Images with polygons" keeps its box at takeover, ${device}`, async ({
            page,
        }) => {
            const errors = hydrationErrors(page);
            await mockNasa(page, {});
            if (device === 'with annotated images') {
                await page.addInitScript(value => {
                    localStorage.setItem('nasa-search.annotations.v1', value);
                }, JSON.stringify(ANNOTATED));
            }
            const { release } = await openHeld(page);
            await expect(imagesControl(page)).toBeVisible();
            await expect(imagesControl(page)).toHaveAttribute('aria-expanded', 'false');
            const before: Box[] = [await field(page).boundingBox(), await imagesControl(page).boundingBox()];

            await release();

            const after: Box[] = [await field(page).boundingBox(), await imagesControl(page).boundingBox()];
            expect(after).toEqual(before);
            await expect(imagesControl(page)).toHaveAttribute('aria-expanded', 'false');
            await expect(field(page)).toBeFocused();
            expect(errors).toEqual([]);
        });
    }

    test('annotated-images FR-025: the control pressed before takeover opens nothing; after it, the panel opens', async ({
        page,
    }) => {
        await mockNasa(page, {});
        const { release } = await openHeld(page);
        await imagesControl(page).click();
        await expect(page.getByRole('listbox', { name: 'Images with polygons' })).toHaveCount(0);
        await expect(page.getByText('No images with polygons yet')).toHaveCount(0);

        await release();

        await expect(imagesControl(page)).toHaveAttribute('aria-expanded', 'false');
        await imagesControl(page).click();
        await expect(page.getByText('No images with polygons yet')).toBeVisible();
    });

    test('FR-010: "moon" typed before takeover is kept with its caret and searched once', async ({ page }) => {
        const errors = hydrationErrors(page);
        const nasa = await mockNasa(page, { moon: { total: 120 } });
        const { release } = await openHeld(page);
        await field(page).pressSequentially('moon');
        await field(page).press('ArrowLeft');
        await field(page).press('ArrowLeft');

        await release();

        await expect(page.getByRole('listbox', { name: /results/i })).toBeVisible();
        await expect(field(page)).toHaveValue('moon');
        await expect(field(page)).toBeFocused();
        expect(await field(page).evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(2);
        // Past the pause, nothing else is asked for.
        await page.waitForTimeout(600);
        expect(nasa.requestsFor('moon')).toBe(1);
        expect(nasa.requests.map(request => request.phrase)).toEqual(['moon']);
        expect(errors).toEqual([]);
    });

    test('FR-011: focus moved to the header before takeover stays there', async ({ page }) => {
        const errors = hydrationErrors(page);
        await mockNasa(page, {});
        const { release } = await openHeld(page);
        await title(page).focus();

        await release();

        await expect(title(page)).toBeFocused();
        expect(errors).toEqual([]);
    });

    test('FR-015, query-history US2-7: an empty focused field with a history suggests over the page at takeover', async ({
        page,
    }) => {
        const errors = hydrationErrors(page);
        await mockNasa(page, {});
        await page.addInitScript(() => {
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
        const { release } = await openHeld(page);
        const before = await field(page).boundingBox();

        await release();

        const panel = page.getByRole('listbox', { name: /suggestions/i });
        await expect(panel.getByRole('option', { name: /moon landing/ })).toBeVisible();
        await expect(field(page)).toBeFocused();
        expect(await field(page).boundingBox()).toEqual(before);
        // Over the page: the panel lives in an overlay pane taken out of the page's flow.
        const position = await panel.evaluate(element => {
            const pane = element.closest('.cdk-overlay-pane');
            return pane ? getComputedStyle(pane).position : 'in flow';
        });
        expect(['absolute', 'fixed']).toContain(position);
        expect(errors).toEqual([]);
    });

    test('FR-011, FR-020: the search page drawn in the browser (a client navigation) focuses its field with no error', async ({
        page,
    }) => {
        const errors: string[] = [];
        page.on('console', message => {
            // The signed-out account mock answers the session check with a 401, which the browser logs.
            if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
                errors.push(message.text());
            }
        });
        await mockNasa(page, {});
        await page.goto('/privacy');
        await expect(page.locator(APP_READY)).toHaveCount(1);

        for (let visit = 0; visit < 3; visit++) {
            await title(page).click();
            await expect(field(page)).toBeFocused();
            await page.goBack();
            await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
        }

        expect(errors).toEqual([]);
    });
});
