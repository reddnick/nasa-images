import { defineConfig, devices } from '@playwright/test';

/**
 * The PWA suite (docs/specs/platform/pwa/plan.md «Verification»): two production builds (`pnpm
 * test:e2e:pwa` makes them with `e2e/pwa/build-pair.mts`) served by `e2e/pwa/serve-builds.mts` on
 * http://localhost:4500, where the worker registers. Outside `pnpm verify` because of the two builds.
 * Workers are allowed; their own requests reach `context.route` in Chromium only (T680), so Firefox and
 * WebKit run only the offline start, with the server down. One worker: a test owns the server's build.
 */
export default defineConfig({
    testDir: './e2e/pwa',
    testMatch: /.*\.pwa-spec\.ts$/,
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env['CI'],
    retries: 0,
    reporter: process.env['CI'] ? 'github' : 'list',
    timeout: 60_000,
    use: {
        baseURL: 'http://localhost:4500',
        serviceWorkers: 'allow',
        trace: 'retain-on-failure',
    },
    webServer: {
        command: 'node e2e/pwa/serve-builds.mts 4500',
        url: 'http://localhost:4500/__build/a',
        reuseExistingServer: false,
        timeout: 30_000,
    },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
        { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    ],
});
