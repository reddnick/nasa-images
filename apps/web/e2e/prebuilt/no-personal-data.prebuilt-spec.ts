import type { BrowserContext } from '@playwright/test';

import { mockAccount } from '../fixtures/account';
import { expect, test } from '../fixtures/test';

const EMAIL = 'ann@example.com';
const PHRASES = ['moon landing', 'mars rover'];
const ADDRESSES = ['/', '/search', '/privacy'] as const;
/** Annotated-images FR-025: a titled image with a polygon, which no delivered page may name or count. */
const IMAGE_TITLE = 'Nearside of the Moon, annotated';
const ANNOTATIONS = {
    version: 1,
    images: [{ id: 'PIA12235', frameWidth: 400, frameHeight: 300, title: IMAGE_TITLE }],
    polygons: [
        {
            id: 'p1',
            imageId: 'PIA12235',
            vertices: [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 5, y: 8 },
            ],
            rotation: 0,
            colorIndex: 0,
            order: 0,
            createdAt: 1,
        },
    ],
};

/**
 * Account and sync states a shared page must not carry (FR-005, FR-014, SC-005 changed 2026-12-06) — in the
 * header of every page; not "checking sign-in" (FR-014) and not the policy's own text (FR-002).
 */
const PERSONAL = [
    /not signed in/i,
    /signed in as/i,
    /\bsign in\b/i,
    /\bsign up\b/i,
    /\bsign out\b/i,
    /\bunavailable\b/i,
    /\bsync\b/i,
    /\bup to date\b/i,
    /\bsending\b/i,
    /\bwaiting\b/i,
    /\boffline\b/i,
    /clear history/i,
];

/** The bytes each address delivers to this browser context — the page as it arrives, before any script. */
async function delivered(context: BrowserContext): Promise<string[]> {
    const page = await context.newPage();
    const bodies: string[] = [];
    for (const address of ADDRESSES) {
        const response = await page.goto(address, { waitUntil: 'commit' });
        bodies.push((await response?.body())?.toString('utf8') ?? '');
    }
    await page.close();
    return bodies;
}

test.describe('platform/prerender FR-005, SC-005: the prebuilt pages carry nothing personal', () => {
    test('the pages are byte-identical signed in with a history and a polygon, signed out, and on a second device (annotated-images SC-005)', async ({
        context,
        account,
        browser,
        baseURL,
    }) => {
        // Signed in, with a history and a session cookie, as a real profile would send it.
        account.addAccount(EMAIL, 'correct horse battery');
        account.signIn(EMAIL);
        await context.addCookies([{ name: 'session', value: 'opaque-session-id', url: baseURL ?? '' }]);
        await context.addInitScript(phrases => {
            const entries = phrases.map((phrase, i) => ({
                phrase,
                firstUsedAt: i,
                lastUsedAt: i,
                useCount: 1,
                openCount: 0,
                lastMatchCount: 3,
            }));
            localStorage.setItem('nasa-search.history.v1', JSON.stringify({ version: 1, entries }));
        }, PHRASES);
        await context.addInitScript(value => {
            localStorage.setItem('nasa-search.annotations.v1', value);
        }, JSON.stringify(ANNOTATIONS));
        const signedIn = await delivered(context);

        const signedOutContext = await browser.newContext({ ignoreHTTPSErrors: true, baseURL });
        await mockAccount(signedOutContext);
        const signedOut = await delivered(signedOutContext);
        await signedOutContext.close();

        const secondDevice = await browser.newContext({ ignoreHTTPSErrors: true, baseURL, locale: 'de-DE' });
        const second = await delivered(secondDevice);
        await secondDevice.close();

        expect(signedIn.every(body => body.length > 0)).toBe(true);
        expect(signedOut).toEqual(signedIn);
        expect(second).toEqual(signedIn);
    });

    test('a scan for the email, the phrases and account or sync wording finds nothing', async ({
        context,
        account,
    }) => {
        account.addAccount(EMAIL, 'correct horse battery');
        account.signIn(EMAIL);
        await context.addInitScript(value => {
            localStorage.setItem('nasa-search.annotations.v1', value);
        }, JSON.stringify(ANNOTATIONS));
        const bodies = await delivered(context);

        for (const [index, body] of bodies.entries()) {
            const address = ADDRESSES[index];
            expect(body, address).not.toContain(EMAIL);
            // Annotated-images FR-025: no image title, no polygon count, no open panel.
            expect(body, address).not.toContain(IMAGE_TITLE);
            expect(body, address).not.toMatch(/\d+ (images? with polygons|polygons?)\b/);
            expect(body, address).not.toContain('aria-expanded="true"');
            for (const phrase of PHRASES) expect(body, address).not.toContain(phrase);
            const header = /<header\b[\s\S]*?<\/header>/.exec(body)?.[0] ?? '';
            expect(header, address).toContain('Checking sign-in');
            for (const wording of PERSONAL) expect(header, `${address} ${String(wording)}`).not.toMatch(wording);
        }
        // The search page's whole text, not only its header: the policy's prose may talk about accounts.
        const searchPage = (bodies[1] ?? '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
        for (const wording of PERSONAL) expect(searchPage, String(wording)).not.toMatch(wording);
    });
});
