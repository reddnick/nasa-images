import { VIEWER_IMAGE } from '../fixtures/nasa';
import { signedIn } from '../fixtures/sync-journeys';
import { expect, Page, test } from '../fixtures/test';

import { measureGesture, openHeavyEditor, percentile } from './editor-gestures';

/**
 * Sync FR-013, SC-005: the editor's frame timing (polygon-editor SC-004) and
 * the suggestions' keystroke time (query-history FR-023) while signed in
 * and syncing — the copy belongs to the signed-in account, 200 changes wait
 * in the outbox and the account never answers, so every finished gesture
 * queues more. Measurements with a ceiling, run with `pnpm --filter web perf`.
 */

const WAITING = 200;
const PHRASES = Array.from({ length: 100 }, (_, index) => `phrase ${index} words`);

/** Signed out: the same 100 phrases; signed in: the copy is the account's and 200 changes wait. */
async function syncingDevice(page: Page): Promise<void> {
    await page.addInitScript(
        ({ waiting, phrases }) => {
            if (localStorage.getItem('nasa-search.sync.v1') !== null) return;
            localStorage.setItem(
                'nasa-search.sync.v1',
                JSON.stringify({
                    version: 1,
                    owner: 'acc-1',
                    cursor: 0,
                    phase: 'ready',
                    status: { status: 'up-to-date' },
                    lastSuccessAt: null,
                    quotaNoticeShown: false,
                }),
            );
            for (let index = 0; index < waiting; index++) {
                const id = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
                localStorage.setItem(
                    `nasa-search.sync.v1.outbox.${id}`,
                    JSON.stringify({
                        accountId: 'acc-1',
                        itemKey: `phrase:gone ${index}`,
                        held: false,
                        change: {
                            op: 'phrase.remove',
                            id,
                            madeAt: 1_700_000_000_000,
                            baseCursor: 0,
                            phrase: `gone ${index}`,
                        },
                    }),
                );
            }
            const now = 1_700_000_000_000;
            const entries = phrases.map((phrase, index) => ({
                phrase,
                firstUsedAt: now + index,
                lastUsedAt: now + index,
                useCount: 1 + (index % 7),
                openCount: index % 3,
                lastMatchCount: 3,
            }));
            localStorage.setItem('nasa-search.history.v1', JSON.stringify({ version: 1, entries }));
        },
        { waiting: WAITING, phrases: PHRASES },
    );
}

function outboxSize(page: Page): Promise<number> {
    return page.evaluate(
        () => Object.keys(localStorage).filter(key => key.startsWith('nasa-search.sync.v1.outbox.')).length,
    );
}

test('sync SC-005, FR-013: signed in with the outbox filling, a drag of 20 × 50 vertices drops no frame', async ({
    page,
    account,
    sync,
}) => {
    signedIn(account);
    sync.hold();
    await syncingDevice(page);
    await openHeavyEditor(page);
    // The editor is modal, so the header is out of the accessibility tree: read the indicator's label directly.
    await expect(page.locator('app-sync-indicator button')).toHaveAttribute('aria-label', 'Sync: Sending…');
    const centre = { x: 60 + 4 * 70, y: 50 + 3 * 65 };
    const durations = await page.evaluate(measureGesture, {
        from: centre,
        frames: 240,
        imageWidth: VIEWER_IMAGE.width,
        handle: false,
    });
    const p50 = percentile(durations, 0.5);
    const p95 = percentile(durations, 0.95);
    const summary = `signed-in drag: frames=${durations.length} p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${Math.max(...durations).toFixed(1)}ms`;
    process.stdout.write(`[perf] ${summary}\n`);
    await test.info().attach('signed-in-drag-frames', { body: summary, contentType: 'text/plain' });

    // The move was queued as a change, after the 200 already waiting.
    await expect.poll(() => outboxSize(page)).toBeGreaterThan(WAITING);
    expect(Math.max(...durations)).toBeLessThan(33.4);
    expect(p95).toBeLessThan(20);
});

for (const isSignedIn of [false, true]) {
    const mode = isSignedIn ? 'signed in with the outbox filling' : 'signed out (baseline)';
    test(`sync SC-005, FR-013: ${mode}, suggestions follow each keystroke within 50 ms`, async ({
        page,
        account,
        sync,
    }) => {
        if (isSignedIn) {
            signedIn(account);
            sync.hold();
            await syncingDevice(page);
        }
        await page.goto('/search');
        const box = page.getByRole('combobox', { name: /search phrase/i });
        await expect(box).toBeFocused();
        if (isSignedIn) {
            await expect(page.locator('app-sync-indicator button')).toHaveAttribute('aria-label', 'Sync: Sending…');
        }
        // From the keystroke to the next painted frame with the new suggestions (two animation frames).
        const timings = await page.evaluate(async (typed: string) => {
            const input = document.querySelector<HTMLInputElement>('input[role="combobox"]');
            if (!input) throw new Error('no search field');
            const results: number[] = [];
            for (let length = 1; length <= typed.length; length++) {
                const started = performance.now();
                input.value = typed.slice(0, length);
                input.dispatchEvent(new Event('input', { bubbles: true }));
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                results.push(performance.now() - started);
            }
            return results;
        }, 'phrase 4 wor');
        const p95 = percentile(timings, 0.95);
        const summary = `${mode} keystrokes: n=${timings.length} p50=${percentile(timings, 0.5).toFixed(1)}ms p95=${p95.toFixed(1)}ms max=${Math.max(...timings).toFixed(1)}ms`;
        process.stdout.write(`[perf] ${summary}\n`);
        await test.info().attach('keystrokes', { body: summary, contentType: 'text/plain' });
        expect(Math.max(...timings)).toBeLessThan(50);
    });
}
