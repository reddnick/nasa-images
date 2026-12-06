import { defineConfig, devices } from '@playwright/test';

/**
 * The prebuilt pages in the browser (platform/prerender plan «Verification»):
 * the production build as `pnpm build` leaves it, served by
 * `e2e/perf/serve-dist.mts` on :4401 (HTTPS, HTTP/2, brotli, each prebuilt
 * page for its address, `index.csr.html` for the rest). Build first; the
 * root `pnpm verify` runs it after `build`. The NASA and account APIs are
 * mocked as in `playwright.config.ts`. Firefox and WebKit run only the
 * without-scripts spec (SC-008); the server is never reused.
 */
export default defineConfig({
    testDir: './e2e/prebuilt',
    testMatch: /.*\.prebuilt-spec\.ts$/,
    fullyParallel: true,
    forbidOnly: !!process.env['CI'],
    retries: process.env['CI'] ? 2 : 0,
    reporter: process.env['CI'] ? 'github' : 'list',
    use: {
        baseURL: 'https://localhost:4401',
        ignoreHTTPSErrors: true,
        // platform/pwa: these checks are about the prebuilt pages, and the worker cannot register over this
        // server's self-signed certificate anyway (NG05604); the worker's own suite is playwright.pwa.config.ts.
        serviceWorkers: 'block',
        trace: 'on-first-retry',
    },
    webServer: {
        command: 'node e2e/perf/serve-dist.mts 4401',
        url: 'https://localhost:4401',
        ignoreHTTPSErrors: true,
        reuseExistingServer: false,
        timeout: 60_000,
    },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'mobile', testIgnore: /serve-dist\.prebuilt-spec\.ts$/, use: { ...devices['Pixel 7'] } },
        { name: 'firefox', testMatch: /no-scripts\.prebuilt-spec\.ts$/, use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', testMatch: /no-scripts\.prebuilt-spec\.ts$/, use: { ...devices['Desktop Safari'] } },
    ],
});
