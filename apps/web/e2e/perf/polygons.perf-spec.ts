import { expect, test } from '@playwright/test';

import { VIEWER_IMAGE } from '../fixtures/nasa';

import { measureGesture, openHeavyEditor, percentile, POLYGONS, VERTICES } from './editor-gestures';

for (const gesture of ['drag', 'rotate'] as const) {
    test(`SC-004: a ${gesture} with ${POLYGONS} polygons of ${VERTICES} vertices drops no frame`, async ({ page }) => {
        await openHeavyEditor(page);
        // The top polygon (the last of the 20) is in the bottom-right cell.
        const centre = { x: 60 + 4 * 70, y: 50 + 3 * 65 };
        if (gesture === 'rotate') {
            // Select it first, so its handle is there.
            await page.evaluate(
                ({ at, imageWidth }) => {
                    const canvas = document.querySelector<HTMLCanvasElement>('app-polygon-canvas canvas');
                    if (!canvas) throw new Error('no canvas');
                    const rect = canvas.getBoundingClientRect();
                    const scale = rect.width / imageWidth;
                    for (const type of ['pointerdown', 'pointerup']) {
                        canvas.dispatchEvent(
                            new PointerEvent(type, {
                                clientX: rect.left + at.x * scale,
                                clientY: rect.top + at.y * scale,
                                bubbles: true,
                                pointerId: 1,
                            }),
                        );
                    }
                },
                { at: centre, imageWidth: VIEWER_IMAGE.width },
            );
        }
        const durations = await page.evaluate(measureGesture, {
            from: centre,
            frames: 240,
            imageWidth: VIEWER_IMAGE.width,
            handle: gesture === 'rotate',
        });
        const p50 = percentile(durations, 0.5);
        const p95 = percentile(durations, 0.95);
        const summary = `${gesture}: frames=${durations.length} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${Math.max(...durations).toFixed(1)}ms`;
        process.stdout.write(`[perf] ${summary}\n`);
        await test.info().attach(`${gesture}-frames`, { body: summary, contentType: 'text/plain' });

        // The gesture really happened: the top polygon was moved or turned, and that was stored.
        await expect
            .poll(() =>
                page.evaluate(() => {
                    const raw = localStorage.getItem('nasa-search.annotations.v1') ?? '{}';
                    const top = (
                        JSON.parse(raw) as { polygons?: { id: string; rotation: number; vertices: { x: number }[] }[] }
                    ).polygons?.find(p => p.id === 'p19');
                    return { rotation: top?.rotation ?? 0, x: top?.vertices[0]?.x ?? 0 };
                }),
            )
            .not.toEqual({ rotation: 0, x: 60 + 4 * 70 + 30 });

        // As for scrolling: rAF deltas are vsync-bound (16.7 ms at 60 Hz); a dropped frame shows as >= 33 ms.
        expect(Math.max(...durations)).toBeLessThan(33.4);
        expect(p95).toBeLessThan(20);
    });
}
