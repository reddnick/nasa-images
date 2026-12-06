import { CDPSession, devices, expect, Page, test } from '@playwright/test';

import { mockAccount } from '../fixtures/account';
import { mockNasa } from '../fixtures/nasa';
import { APP_READY } from '../prebuilt/app-scripts';

/**
 * annotations/annotated-images SC-003 on the built output (`pnpm build`, served on :4400): with 500
 * annotated images on the device, the panel shows its first items within 200 ms of the control being
 * activated, and scrolling it keeps 95 % of frames under 16 ms. A measurement: the numbers go into the
 * feature's tasks and `handoff/done.md`.
 *
 * Frames are read as `requestAnimationFrame` intervals while the list scrolls one step per frame. At 60 Hz
 * an on-time frame is one vsync, 16.7 ms: "under 16 ms" is read as "within its vsync" (≤ 17.7 ms with
 * 1 ms of timer jitter) and as "not dropped" (< 1.5 vsyncs) — headless Chromium's rAF cadence jitters by a
 * few ms even with nothing to do — with the main thread's own work per frame (CDP `TaskDuration`) beside.
 * Run as is (desktop) and with the CPU slowed 4× (a mid-range phone).
 */
const IMAGES = 500;
const STORAGE_KEY = 'nasa-search.annotations.v1';
const VSYNC_MS = 1000 / 60;

function seed(count: number): object {
    const images = Array.from({ length: count }, (_, n) => ({
        id: `img-${n}`,
        frameWidth: 400,
        frameHeight: 300,
        title: `Annotated image ${n}`,
    }));
    const polygons = images.map(({ id }, n) => ({
        id: `${id}-p`,
        imageId: id,
        vertices: [
            { x: 10, y: 10 },
            { x: 100, y: 10 },
            { x: 50, y: 80 },
        ],
        rotation: 0,
        colorIndex: 0,
        order: 0,
        createdAt: 1_000 + n,
        changedAt: 1_000 + n,
    }));
    return { version: 1, images, polygons };
}

/** In the page: activates the control and returns the ms until the first item is on screen (painted frame). */
function timeToFirstItems(): Promise<number> {
    return new Promise(resolve => {
        const button = document.querySelector<HTMLButtonElement>('button[aria-label="Images with polygons"]');
        if (!button) throw new Error('no control');
        const started = performance.now();
        button.click();
        const check = (): void => {
            if (document.querySelector('[role="listbox"][aria-label="Images with polygons"] [role="option"]')) {
                // The item is in the DOM; the next frame is the one that shows it.
                requestAnimationFrame(() => resolve(performance.now() - started));
            } else {
                requestAnimationFrame(check);
            }
        };
        check();
    });
}

/** In the page: scrolls the panel's list one step per frame and returns the frames' intervals in ms. */
function scrollFrames({
    step,
    frames,
}: {
    step: number;
    frames: number;
}): Promise<{ durations: number[]; options: number }> {
    return new Promise(resolve => {
        const list = document.querySelector<HTMLElement>('[role="listbox"][aria-label="Images with polygons"]');
        if (!list) throw new Error('no panel list');
        const durations: number[] = [];
        let last = performance.now();
        let count = 0;
        const tick = (): void => {
            const now = performance.now();
            durations.push(now - last);
            last = now;
            list.scrollTop += step;
            if (++count < frames) requestAnimationFrame(tick);
            else resolve({ durations: durations.slice(1), options: list.querySelectorAll('[role="option"]').length });
        };
        requestAnimationFrame(tick);
    });
}

async function taskDuration(cdp: CDPSession): Promise<number> {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return metrics.find(metric => metric.name === 'TaskDuration')?.value ?? 0;
}

const percentile = (values: readonly number[], p: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
};
const median = (values: readonly number[]): number => percentile(values, 0.5);

async function openPage(page: Page): Promise<void> {
    await mockAccount(page.context());
    await mockNasa(page, {});
    await page.addInitScript(
        ({ key, value }) => {
            if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
        },
        { key: STORAGE_KEY, value: seed(IMAGES) },
    );
    await page.goto('/search');
    await expect(page.locator(APP_READY)).toHaveCount(1);
    // The panel's code is prefetched when the browser is idle; a user clicks after that.
    await page.waitForTimeout(1_500);
}

for (const cpu of [1, 4] as const) {
    test(`SC-003: 500 annotated images — first items and scrolling (CPU ×${cpu})`, async ({ browser }) => {
        const context = await browser.newContext({ ...devices['Desktop Chrome'], ignoreHTTPSErrors: true });
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send('Performance.enable');
        if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
        await openPage(page);

        // First items: five openings, the first one included (its chunk prefetched, not yet run).
        const openings: number[] = [];
        for (let attempt = 0; attempt < 5; attempt++) {
            openings.push(await page.evaluate(timeToFirstItems));
            await expect(page.getByRole('listbox', { name: 'Images with polygons' })).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(page.getByRole('listbox', { name: 'Images with polygons' })).toBeHidden();
            await page.waitForTimeout(300);
        }

        // Scrolling: the whole list, 2 items a frame.
        await page.getByRole('button', { name: 'Images with polygons' }).click();
        await expect(page.getByRole('listbox', { name: 'Images with polygons' })).toBeVisible();
        await page.waitForTimeout(500);
        const busyBefore = await taskDuration(cdp);
        const { durations, options } = await page.evaluate(scrollFrames, { step: 144, frames: 240 });
        const busyMs = ((await taskDuration(cdp)) - busyBefore) * 1000;
        const onTime = durations.filter(ms => ms <= VSYNC_MS + 1).length / durations.length;
        // A dropped frame shows as two vsyncs (≥ 33 ms); anything under 1.5 vsyncs is one frame with jitter.
        const notDropped = durations.filter(ms => ms < VSYNC_MS * 1.5).length / durations.length;
        const summary =
            `CPU x${cpu}: first items ${openings.map(ms => ms.toFixed(0)).join(', ')} ms (median ${median(openings).toFixed(0)}, ` +
            `first ${openings[0]?.toFixed(0)}); frames=${durations.length} p50=${median(durations).toFixed(1)} ` +
            `p95=${percentile(durations, 0.95).toFixed(1)} max=${Math.max(...durations).toFixed(1)} ms, ` +
            `${(onTime * 100).toFixed(1)} % within one vsync, ${(notDropped * 100).toFixed(1)} % not dropped; main-thread work ${(busyMs / durations.length).toFixed(1)} ms/frame; ` +
            `rendered items ${options} of ${IMAGES}`;
        process.stdout.write(`[perf] SC-003 ${summary}\n`);
        await test.info().attach(`sc-003-cpu-${cpu}`, { body: summary, contentType: 'text/plain' });

        // FR-010: the DOM stays bounded whatever the number of images.
        expect(options).toBeLessThan(40);
        await context.close();
    });
}
