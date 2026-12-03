import { defineConfig, devices } from '@playwright/test';

import base from './playwright.config';

/**
 * Measurements, not gates: frame timing while scrolling and the time to
 * first results (plan § Verification, SC-001, SC-004). Run on demand with
 * `pnpm --filter web perf`; the numbers go into the README.
 */
export default defineConfig({
    ...base,
    testMatch: /.*\.perf-spec\.ts$/,
    fullyParallel: false,
    workers: 1,
    retries: 0,
    reporter: 'list',
    use: { ...base.use, baseURL: 'http://localhost:4301' },
    webServer: {
        ...base.webServer,
        command: 'pnpm exec ng serve --port 4301 --configuration production',
        url: 'http://localhost:4301',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
