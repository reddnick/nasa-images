import { mockNasa } from '../fixtures/nasa';
import { expect, Page, test } from '../fixtures/test';

import { APP_READY, holdMain } from './app-scripts';

/** How many pixels differ between two PNG screenshots of the same size, counted in the page itself. */
function differingPixels(page: Page, before: Buffer, after: Buffer): Promise<number> {
    return page.evaluate(
        async ([a, b]) => {
            const decode = async (base64: string): Promise<ImageData> => {
                const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
                const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
                const context = canvas.getContext('2d');
                if (!context) throw new Error('no 2d context');
                context.drawImage(bitmap, 0, 0);
                return context.getImageData(0, 0, bitmap.width, bitmap.height);
            };
            const [first, second] = await Promise.all([decode(a), decode(b)]);
            if (first.width !== second.width || first.height !== second.height) return Number.POSITIVE_INFINITY;
            let count = 0;
            for (let i = 0; i < first.data.length; i += 4) {
                if (
                    first.data[i] !== second.data[i] ||
                    first.data[i + 1] !== second.data[i + 1] ||
                    first.data[i + 2] !== second.data[i + 2]
                ) {
                    count++;
                }
            }
            return count;
        },
        [before.toString('base64'), after.toString('base64')] as const,
    );
}

/** The page outside the account area: the routed page (field, hint) and the title. */
async function shoot(page: Page): Promise<Buffer[]> {
    const options = { animations: 'disabled', caret: 'hide' } as const;
    return [
        await page.locator('main').screenshot(options),
        await page.getByRole('link', { name: 'NASA Image Search' }).screenshot(options),
    ];
}

/**
 * QA 2026-12-06 BUG 1 (FR-008, User Story 1 scenario 1, User Story 2 scenario 1): the field has focus from
 * the first paint, so it looks focused from the first paint — and the app takes that focus over as it is,
 * so nothing outside the account area changes by a single pixel at takeover.
 */
test.describe('platform/prerender: the focused field looks the same before and after takeover', () => {
    for (const { name, colorScheme, width } of [
        { name: 'light at 1280 px', colorScheme: 'light', width: 1280 },
        { name: 'dark at 360 px', colorScheme: 'dark', width: 360 },
    ] as const) {
        test(`QA BUG 1: ${name}, the page outside the account area is pixel-identical`, async ({ page }) => {
            await page.setViewportSize({ width, height: 800 });
            await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
            await mockNasa(page, {});
            const held = await holdMain(page);
            await page.goto('/search', { waitUntil: 'commit' });
            const field = page.getByRole('combobox', { name: 'Search phrase' });
            await expect(field).toBeFocused();
            await page.waitForTimeout(1_500);
            const before = await shoot(page);

            held.release();
            await expect(page.locator(APP_READY)).toHaveCount(1);
            await page.waitForTimeout(1_500);
            const after = await shoot(page);

            await expect(field).toBeFocused();
            for (const [index, shot] of before.entries()) {
                const other = after[index];
                if (!other) throw new Error('missing screenshot');
                expect(await differingPixels(page, shot, other), ['main', 'title'][index]).toBe(0);
            }
        });
    }

    test('QA BUG 1: the app marks the field focused at takeover, without waiting for a focus event', async ({
        page,
    }) => {
        await mockNasa(page, {});
        // The account check never answers, so no later change detection can hide a missed takeover.
        await page.route('**/api/v1/**', () => undefined);
        await page.goto('/search');
        await expect(page.locator(APP_READY)).toHaveCount(1);
        await expect(page.locator('mat-form-field')).toHaveClass(/\bmat-focused\b/, { timeout: 1_000 });
    });
});
