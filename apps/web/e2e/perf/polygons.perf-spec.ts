import { expect, Page, test } from '@playwright/test';

import { mockNasa, VIEWER_IMAGE } from '../fixtures/nasa';

const POLYGONS = 20;
const VERTICES = 50;
const IMAGE_ID = 'moon-0';

/** 20 star-shaped polygons of 50 vertices each, spread over the picture — the spec's worst case (SC-004). */
function heavyAnnotations(): object {
    const polygons = Array.from({ length: POLYGONS }, (_polygon, index) => {
        const cx = 60 + (index % 5) * 70;
        const cy = 50 + Math.floor(index / 5) * 65;
        const vertices = Array.from({ length: VERTICES }, (_vertex, v) => {
            const angle = (v / VERTICES) * 2 * Math.PI;
            const radius = v % 2 === 0 ? 30 : 18;
            return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
        });
        return {
            id: `p${index}`,
            imageId: IMAGE_ID,
            vertices,
            rotation: 0,
            colorIndex: index % 6,
            order: index,
            createdAt: 1,
        };
    });
    return {
        version: 1,
        images: [{ id: IMAGE_ID, frameWidth: VIEWER_IMAGE.width, frameHeight: VIEWER_IMAGE.height }],
        polygons,
    };
}

async function openHeavyEditor(page: Page): Promise<void> {
    await mockNasa(page, { moon: { total: 3 } });
    await page.addInitScript(
        value => localStorage.setItem('nasa-search.annotations.v1', JSON.stringify(value)),
        heavyAnnotations(),
    );
    await page.goto('/search');
    await page.getByRole('combobox', { name: /search phrase/i }).fill('moon');
    await page.locator(`#result-${IMAGE_ID}`).click();
    await expect(page.locator('mat-dialog-container')).not.toHaveClass(/mdc-dialog--opening/);
    await expect(page.getByRole('dialog').getByRole('status')).toBeHidden();
}

/**
 * Presses the last polygon at its centre (image px) and moves the pointer
 * one display pixel per animation frame, as a hand would; returns every
 * frame's duration in ms. `handle` starts from the rotation handle instead.
 */
function measureGesture({
    from,
    frames,
    imageWidth,
    handle,
}: {
    from: { x: number; y: number };
    frames: number;
    imageWidth: number;
    handle: boolean;
}): Promise<number[]> {
    return new Promise(resolve => {
        const canvas = document.querySelector<HTMLCanvasElement>('app-polygon-canvas canvas');
        if (!canvas) throw new Error('no canvas');
        const rect = canvas.getBoundingClientRect();
        const scale = rect.width / imageWidth;
        const x0 = rect.left + from.x * scale;
        const y0 = rect.top + from.y * scale - (handle ? 40 : 0);
        const fire = (type: string, x: number, y: number): void => {
            canvas.dispatchEvent(
                new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, isPrimary: true }),
            );
        };
        fire('pointerdown', x0, y0);
        const durations: number[] = [];
        let last = performance.now();
        let count = 0;
        const tick = (): void => {
            const now = performance.now();
            durations.push(now - last);
            last = now;
            count++;
            // A drag moves sideways; a rotation circles the centre.
            if (handle) {
                const angle = -Math.PI / 2 + (count / frames) * Math.PI;
                fire('pointermove', x0 + 40 * Math.cos(angle), y0 + 40 + 40 * Math.sin(angle));
            } else {
                fire('pointermove', x0 + (count % 60) - 30, y0);
            }
            if (count < frames) {
                requestAnimationFrame(tick);
            } else {
                fire('pointerup', x0, y0);
                resolve(durations.slice(1));
            }
        };
        requestAnimationFrame(tick);
    });
}

const percentile = (values: number[], p: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
};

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
