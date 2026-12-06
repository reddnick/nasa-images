import type { Page, Route } from '@playwright/test';

/** The app's own scripts: `main` and the lazy chunks the build hashes. */
const APP_SCRIPT = /\/(main|chunk)-[\w-]+\.js$/;

/**
 * The app never runs: each of its scripts arrives empty and valid, as on a connection that drops after
 * the page. No script fails, so the start-up script's one reload (FR-018) does not kick in.
 */
export async function blockAppScripts(page: Page): Promise<void> {
    await page.route(APP_SCRIPT, route =>
        route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: '' }),
    );
}

/**
 * `main` is held back until `release()` — the page is shown and can be used before the app takes it
 * over (platform/prerender User Story 2). The chunks it imports are not held.
 */
export async function holdMain(page: Page): Promise<{ release: () => void }> {
    let release = (): void => undefined;
    const released = new Promise<void>(resolve => (release = resolve));
    await page.route(/\/main-[\w-]+\.js$/, async (route: Route) => {
        await released;
        await route.fallback();
    });
    return { release: () => release() };
}

/** Whether the app has taken over the page (`core/lifecycle/takeover.ts`). */
export const APP_READY = 'html[data-app-ready]';
