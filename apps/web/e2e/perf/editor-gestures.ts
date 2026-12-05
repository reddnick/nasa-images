import { expect, Page } from '@playwright/test';

import { mockNasa, VIEWER_IMAGE } from '../fixtures/nasa';

/** The editor's worst case (polygon-editor SC-004) and how a gesture is timed — shared by the perf specs. */
export const POLYGONS = 20;
export const VERTICES = 50;
export const IMAGE_ID = 'moon-0';

/** 20 star-shaped polygons of 50 vertices each, spread over the picture — the spec's worst case (SC-004). */
export function heavyAnnotations(): object {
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

export async function openHeavyEditor(page: Page): Promise<void> {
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
export function measureGesture({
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

export const percentile = (values: number[], p: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;
};
