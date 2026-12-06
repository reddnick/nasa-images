import { defineConfig } from '@playwright/test';

/**
 * The first page on the audit's throttled mobile profile (web performance
 * audit 2026-12-04; `platform/prerender` SC-001–SC-003): the production
 * build as `pnpm build` leaves it, served by `e2e/perf/serve-dist.mts` on
 * :4400 (HTTPS, HTTP/2, brotli). A measurement, not a gate — build first,
 * then `pnpm --filter web perf:first-page` (SC-001–SC-003) or `perf:takeover`
 * (SC-006, SC-007); the numbers go into `HANDOFF.md`. `perf:annotated-images`:
 * annotations/annotated-images SC-003 on the same output, desktop and CPU ×4.
 */
export default defineConfig({
    testDir: './e2e/perf',
    testMatch: /(first-page|takeover|annotated-images)\.perf-spec\.ts$/,
    fullyParallel: false,
    workers: 1,
    retries: 0,
    reporter: 'list',
    timeout: 300_000,
    use: { baseURL: 'https://localhost:4400', ignoreHTTPSErrors: true },
    webServer: {
        command: 'node e2e/perf/serve-dist.mts 4400',
        url: 'https://localhost:4400',
        ignoreHTTPSErrors: true,
        reuseExistingServer: false,
        timeout: 60_000,
    },
});
