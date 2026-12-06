import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: { tsconfigPaths: true },
    test: {
        globals: true,
        root: './',
        include: ['**/*.e2e-spec.ts'],
        // Every app a suite boots gets a fresh database file of its own (test/support/test-app.ts
        // overrides DATABASE_URL); each test sends its own X-Forwarded-For, trusted through one proxy hop.
        env: {
            NODE_ENV: 'test',
            DATABASE_URL: ':memory:',
            TRUST_PROXY: '1',
            SESSION_COOKIE_SECURE: 'true',
            CORS_ORIGINS: 'http://localhost:4200',
            // The suites share one source for requests without X-Forwarded-For and a clock that
            // never passes a minute; the throttle e2e sets its own low rate.
            API_REQUESTS_PER_MINUTE: '1000000',
        },
    },
});
