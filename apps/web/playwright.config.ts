import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests against `ng serve` with the NASA API mocked in every test
 * (plan § Verification): deterministic, offline, and fast enough for
 * `pnpm verify`. Port 4300 keeps clear of a running dev server on 4200.
 */
export default defineConfig({
    testDir: './e2e',
    testMatch: /.*\.e2e-spec\.ts$/,
    fullyParallel: true,
    forbidOnly: !!process.env['CI'],
    retries: process.env['CI'] ? 2 : 0,
    reporter: process.env['CI'] ? 'github' : 'list',
    use: {
        baseURL: 'http://localhost:4300',
        trace: 'on-first-retry',
    },
    webServer: {
        command: 'pnpm exec ng serve --port 4300',
        url: 'http://localhost:4300',
        // Never reuse: a server left on this port by another worktree would be tested in silence (2026-12-03).
        reuseExistingServer: false,
        timeout: 180_000,
    },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'mobile', use: { ...devices['Pixel 7'] } },
    ],
});
