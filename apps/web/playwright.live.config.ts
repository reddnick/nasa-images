import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

/**
 * One journey against the real account API (auth/accounts plan
 * «Verification (web)»): the API is built and started on :3100 with a
 * fresh database file in a temporary folder — a fresh process and database
 * per run, so the per-source sign-up limit never carries over; a file, not
 * `:memory:`, whose single libSQL connection a sync transaction would hold
 * while other requests wait (ADR-0014) — and `ng serve` on :4301 proxies
 * `/api` to it.
 * Neither server is reused: a server left by another worktree would be
 * tested in silence.
 */
export default defineConfig({
    testDir: './e2e/live',
    testMatch: /.*\.live-spec\.ts$/,
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env['CI'],
    retries: 0,
    reporter: process.env['CI'] ? 'github' : 'list',
    use: {
        baseURL: 'http://localhost:4301',
        trace: 'retain-on-failure',
    },
    webServer: [
        {
            command: 'pnpm run build && node dist/main.js',
            cwd: '../api',
            url: 'http://localhost:3100/api/v1/health',
            env: {
                PORT: '3100',
                DATABASE_URL: `file:${join(mkdtempSync(join(tmpdir(), 'api-live-')), 'api.sqlite')}`,
                NODE_ENV: 'development',
            },
            reuseExistingServer: false,
            timeout: 180_000,
        },
        {
            command: 'pnpm exec ng serve --port 4301',
            url: 'http://localhost:4301',
            env: { API_PROXY_TARGET: 'http://localhost:3100' },
            reuseExistingServer: false,
            timeout: 180_000,
        },
    ],
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
