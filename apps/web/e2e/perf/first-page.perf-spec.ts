import { devices, expect, test } from '@playwright/test';

import { mockNasa } from '../fixtures/nasa';

/**
 * The first page (`/`) on the audit's throttled mobile profile (web
 * performance audit 2026-12-04): Pixel 7, 4× CPU, slow 4G (562.5 ms RTT,
 * 1.47 Mbps down, 675 kbps up), a fresh browser per run, NASA mocked with a
 * 700 ms answer, the account API unreachable. Median of 5 cold runs of FCP,
 * LCP, the time until the app is usable, CLS until usable, the shift caused
 * by takeover, and the rounds of requests before LCP. Measurements, not
 * gates. platform/prerender (T830): "usable" is `html[data-app-ready]` — the
 * prebuilt page has the field before any script runs — and the baseline is
 * the same commit built with `pnpm build:csr`.
 */

const RUNS = 5;
const SLOW_4G = {
    offline: false,
    latency: 562.5,
    downloadThroughput: (1474.56 * 1024) / 8,
    uploadThroughput: (675 * 1024) / 8,
};

interface Fetch {
    readonly name: string;
    readonly start: number;
    readonly end: number;
    readonly bytes: number;
}

interface PageTimings {
    readonly fcp: number;
    readonly lcp: number;
    readonly lcpElement: string;
    readonly usable: number;
    readonly clsUntilUsable: number;
    /**
     * The shift from one frame before `data-app-ready` to 1 s after it (SC-003), outside the account area:
     * the takeover's own.
     */
    readonly clsTakeover: number;
    /** The same window, inside the account area only — its own state change as the session becomes known (FR-009). */
    readonly clsAccountArea: number;
    readonly clsTotal: number;
    /** What moved in the takeover window, with when (ms after `data-app-ready`) and how much. */
    readonly takeoverShifts: readonly string[];
    readonly fetches: readonly Fetch[];
}

interface FirstPageProbe {
    fcp?: number;
    /** When `data-app-ready` appeared on `<html>`. */
    ready?: number;
    usable?: number;
    lcp: { t: number; element: string }[];
    shifts: { t: number; value: number; sources: string[]; isAccountArea: boolean }[];
}

declare global {
    interface Window {
        firstPageProbe?: FirstPageProbe;
    }
}

/** Runs before any script of the page: paint, largest paint, layout shifts, and the field's first free task. */
function installProbe(): void {
    const probe: FirstPageProbe = { lcp: [], shifts: [] };
    window.firstPageProbe = probe;
    const describe = (element: Element | null): string =>
        element
            ? `${element.tagName.toLowerCase()}${element.className ? '.' + String(element.className).split(' ').join('.') : ''} "${(element.textContent ?? '').trim().slice(0, 40)}"`
            : '(gone)';
    new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (entry.name === 'first-contentful-paint') probe.fcp = entry.startTime;
    }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver(list => {
        for (const entry of list.getEntries() as (PerformanceEntry & { element: Element | null })[])
            probe.lcp.push({ t: entry.startTime, element: describe(entry.element) });
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver(list => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
            sources?: readonly { node: Node | null }[];
        })[])
            if (!entry.hadRecentInput)
                probe.shifts.push({
                    t: entry.startTime,
                    value: entry.value,
                    sources: (entry.sources ?? []).map(source =>
                        source.node instanceof Element ? describe(source.node) : (source.node?.nodeName ?? '(gone)'),
                    ),
                    // FR-009: the account area changes inside its own space as the session becomes known.
                    isAccountArea: (entry.sources ?? []).every(source => {
                        const element =
                            source.node instanceof Element ? source.node : (source.node?.parentElement ?? null);
                        // The account area: the header group around the account button, or anything in it.
                        const area = document.querySelector('app-account-menu')?.parentElement ?? null;
                        return element !== null && area !== null && area.contains(element);
                    }),
                });
    }).observe({ type: 'layout-shift', buffered: true });
    // Usable: the app has taken over (`core/lifecycle/takeover.ts` marks `<html data-app-ready>` once its
    // first page is drawn) and the task that drew it is over — the first moment a keystroke is handled.
    // A message-channel task runs right after that task.
    const ready = new MutationObserver(() => {
        if (!document.documentElement.hasAttribute('data-app-ready')) return;
        ready.disconnect();
        probe.ready = performance.now();
        const channel = new MessageChannel();
        channel.port1.onmessage = () => (probe.usable = performance.now());
        channel.port2.postMessage(0);
    });
    // `<html>` does not exist yet when this runs: watch the document for it and its attribute.
    ready.observe(document, { subtree: true, attributes: true, attributeFilter: ['data-app-ready'] });
}

/** A request's round: one more than the latest round of any request that had finished when it started. */
function rounds(fetches: readonly Fetch[]): Map<Fetch, number> {
    const round = new Map<Fetch, number>();
    for (const fetch of [...fetches].sort((a, b) => a.start - b.start)) {
        let before = 0;
        for (const [done, n] of round) if (done.end <= fetch.start) before = Math.max(before, n);
        round.set(fetch, before + 1);
    }
    return round;
}

function median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

test('first page on the throttled mobile profile, median of 5 cold runs', async ({ playwright, baseURL }) => {
    const runs: (PageTimings & { roundsBeforeLcp: number; bytesBeforeLcp: number; waterfall: string })[] = [];
    for (let run = 0; run < RUNS; run++) {
        const browser = await playwright.chromium.launch();
        try {
            const { defaultBrowserType: _, ...pixel7 } = devices['Pixel 7'];
            const context = await browser.newContext({ ...pixel7, ignoreHTTPSErrors: true });
            const page = await context.newPage();
            await mockNasa(page, { moon: { total: 120, delayMs: 700 } });
            const cdp = await context.newCDPSession(page);
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            await cdp.send('Network.enable');
            await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
            await page.addInitScript(installProbe);

            await page.goto(`${baseURL}/`);
            await page.waitForFunction(() => window.firstPageProbe?.usable !== undefined, undefined, {
                timeout: 60_000,
            });
            // Late largest paints and shifts settle; the account check fails and its retries end.
            await page.waitForTimeout(3_000);
            await expect(page.getByRole('combobox', { name: 'Search phrase' })).toBeVisible();

            const timings = await page.evaluate((): PageTimings => {
                const probe = window.firstPageProbe;
                if (!probe || probe.fcp === undefined || probe.usable === undefined || probe.ready === undefined)
                    throw new Error('probe incomplete');
                const usable = probe.usable;
                const ready = probe.ready;
                const FRAME = 1000 / 60;
                const last = probe.lcp.at(-1);
                if (!last) throw new Error('no largest contentful paint');
                const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
                const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
                const ownCode = resources.filter(
                    entry => entry.name.startsWith(location.origin) && /\.(js|css)$/.test(new URL(entry.name).pathname),
                );
                return {
                    fcp: probe.fcp,
                    lcp: last.t,
                    lcpElement: last.element,
                    usable,
                    clsUntilUsable: probe.shifts.filter(s => s.t <= usable).reduce((sum, s) => sum + s.value, 0),
                    clsTakeover: probe.shifts
                        .filter(s => s.t >= ready - FRAME && s.t <= ready + 1_000 && !s.isAccountArea)
                        .reduce((sum, s) => sum + s.value, 0),
                    clsAccountArea: probe.shifts
                        .filter(s => s.t >= ready - FRAME && s.t <= ready + 1_000 && s.isAccountArea)
                        .reduce((sum, s) => sum + s.value, 0),
                    clsTotal: probe.shifts.reduce((sum, s) => sum + s.value, 0),
                    takeoverShifts: probe.shifts
                        .filter(s => s.t >= ready - FRAME && s.t <= ready + 1_000)
                        .map(s => `+${Math.round(s.t - ready)} ms ${s.value.toFixed(4)}: ${s.sources.join(' | ')}`),
                    fetches: [navigation, ...ownCode].map(entry => ({
                        name: entry.entryType === 'navigation' ? '(document)' : new URL(entry.name).pathname.slice(1),
                        start: entry.startTime,
                        end: entry.responseEnd,
                        bytes: entry.transferSize,
                    })),
                };
            });
            const round = rounds(timings.fetches);
            const beforeLcp = timings.fetches.filter(fetch => fetch.end <= timings.lcp);
            const byRound = new Map<number, string[]>();
            for (const fetch of beforeLcp) {
                const n = round.get(fetch) ?? 0;
                byRound.set(n, [
                    ...(byRound.get(n) ?? []),
                    `${fetch.name} ${Math.round(fetch.start)}→${Math.round(fetch.end)}`,
                ]);
            }
            runs.push({
                ...timings,
                roundsBeforeLcp: byRound.size,
                bytesBeforeLcp: beforeLcp.reduce((sum, fetch) => sum + fetch.bytes, 0),
                waterfall: [...byRound]
                    .sort(([a], [b]) => a - b)
                    .map(([n, names]) => `    round ${n}: ${names.join(', ')}`)
                    .join('\n'),
            });
        } finally {
            await browser.close();
        }
    }

    const ms = (value: number): string => `${Math.round(value)} ms`;
    const lines = runs.map(
        (run, index) =>
            `run ${index + 1}: FCP ${ms(run.fcp)}, LCP ${ms(run.lcp)} (${run.lcpElement}), usable ${ms(run.usable)}, ` +
            `CLS ${run.clsUntilUsable.toFixed(4)} until usable / ${run.clsTakeover.toFixed(4)} takeover ` +
            `(+${run.clsAccountArea.toFixed(4)} inside the account area) / ${run.clsTotal.toFixed(4)} total, ` +
            `${run.roundsBeforeLcp} rounds and ${(run.bytesBeforeLcp / 1024).toFixed(1)} kB before LCP`,
    );
    const middle = runs.find(run => run.lcp === median(runs.map(r => r.lcp)));
    lines.push(`waterfall of the median-LCP run:\n${middle?.waterfall ?? ''}`);
    lines.push(
        `takeover shifts of the median-LCP run:\n${(middle?.takeoverShifts ?? []).map(l => `    ${l}`).join('\n')}`,
    );
    lines.push(
        `MEDIAN of ${RUNS}: FCP ${ms(median(runs.map(r => r.fcp)))}, LCP ${ms(median(runs.map(r => r.lcp)))}, ` +
            `usable ${ms(median(runs.map(r => r.usable)))}, CLS until usable ${median(runs.map(r => r.clsUntilUsable)).toFixed(4)}, ` +
            `CLS takeover max ${Math.max(...runs.map(r => r.clsTakeover)).toFixed(4)} ` +
            `(account area max ${Math.max(...runs.map(r => r.clsAccountArea)).toFixed(4)}), ` +
            `CLS total ${median(runs.map(r => r.clsTotal)).toFixed(4)}, rounds before LCP ${median(runs.map(r => r.roundsBeforeLcp))}, ` +
            `kB before LCP ${(median(runs.map(r => r.bytesBeforeLcp)) / 1024).toFixed(1)}`,
    );
    const summary = lines.join('\n');
    process.stdout.write(`${summary}\n`);
    await test.info().attach('first-page', { body: summary, contentType: 'text/plain' });
});
