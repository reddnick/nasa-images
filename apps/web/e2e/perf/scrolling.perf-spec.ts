import { expect, Page, test } from '@playwright/test';

import { mockNasa } from '../fixtures/nasa';

const ROWS = 2_000;

async function loadRows(page: Page, rows: number): Promise<void> {
    const box = page.getByRole('listbox', { name: /results/i });
    const loaded = page.getByText(new RegExp(`^\\s*${rows.toLocaleString('en-US')} of`));
    for (let i = 0; i < rows / 50 + 5; i++) {
        await box.evaluate(el => el.scrollTo(0, el.scrollHeight));
        await page.waitForTimeout(60);
        if ((await loaded.count()) > 0) break;
    }
    await expect(loaded).toBeVisible();
    await box.evaluate(el => el.scrollTo(0, 0));
}

/**
 * Scrolls the viewport step by step inside rAF and returns every frame's duration in ms and the
 * layout-shift score Chrome reported meanwhile (a field CLS would count it).
 */
function measureFrames({
    step,
    frames,
}: {
    step: number;
    frames: number;
}): Promise<{ durations: number[]; options: number; layoutShift: number }> {
    return new Promise(resolve => {
        // By name: the history suggestion panel is a listbox too, and comes first in the document.
        const el = document.querySelector<HTMLElement>('[role="listbox"][aria-label="Search results"]');
        if (!el) throw new Error('no listbox');
        let layoutShift = 0;
        const shifts = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) layoutShift += 'value' in entry ? Number(entry.value) : 0;
        });
        shifts.observe({ type: 'layout-shift' });
        const durations: number[] = [];
        let last = performance.now();
        let count = 0;
        const tick = (): void => {
            const now = performance.now();
            durations.push(now - last);
            last = now;
            el.scrollTop += step;
            if (++count < frames) {
                requestAnimationFrame(tick);
            } else {
                for (const entry of shifts.takeRecords()) layoutShift += 'value' in entry ? Number(entry.value) : 0;
                shifts.disconnect();
                resolve({
                    durations: durations.slice(1),
                    options: el.querySelectorAll('[role="option"]').length,
                    layoutShift,
                });
            }
        };
        requestAnimationFrame(tick);
    });
}

const percentile = (values: number[], p: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
};

test('SC-004: scrolling 2 000 loaded rows drops no frame and keeps the DOM bounded', async ({ page }) => {
    await mockNasa(page, { moon: { total: 20_299 } });
    await page.goto('/search');
    await page.getByRole('combobox', { name: /search phrase/i }).fill('moon');
    await loadRows(page, ROWS);

    const { durations, options, layoutShift } = await page.evaluate(measureFrames, { step: 240, frames: 240 });
    const p95 = percentile(durations, 0.95);
    const p50 = percentile(durations, 0.5);
    const summary = `frames=${durations.length} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${Math.max(...durations).toFixed(1)}ms rendered options=${options} of ${ROWS} layout shift=${layoutShift.toFixed(3)}`;
    process.stdout.write(`[perf] ${summary}\n`);
    await test.info().attach('scroll-frames', { body: summary, contentType: 'text/plain' });

    // rAF deltas are vsync-bound: 16.7 ms is the floor at 60 Hz, a dropped frame shows as >= 33 ms.
    expect(options).toBeLessThan(80);
    expect(Math.max(...durations)).toBeLessThan(33.4);
    expect(p95).toBeLessThan(20);
    // Recycled rows used to be reported as shifts although nothing moved on screen (CLS 34 over 500 rows).
    expect(layoutShift).toBeLessThan(0.01);
});

test('SC-001: first results appear within the typing pause plus a round-trip', async ({ page }) => {
    await mockNasa(page, { moon: { total: 20_299, delayMs: 150 } });
    await page.goto('/search');
    const field = page.getByRole('combobox', { name: /search phrase/i });
    const started = Date.now();
    await field.fill('moon');
    await expect(page.getByRole('option').first()).toBeVisible();
    const elapsed = Date.now() - started;
    process.stdout.write(`[perf] first results after ${elapsed} ms (pause 300 ms + mocked 150 ms round-trip)\n`);
    await test.info().attach('first-results', { body: `${elapsed} ms`, contentType: 'text/plain' });
    expect(elapsed).toBeLessThan(1_000);
});
