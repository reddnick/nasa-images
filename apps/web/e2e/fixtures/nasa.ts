import { Page, Route } from '@playwright/test';

/** Mirrors the plan's API contract: the fields the app reads from a NASA search answer. */
interface NasaItem {
    data: [{ nasa_id: string; title: string; date_created: string; center?: string }];
    links: { href: string; rel: string; render: string; width?: number; height?: number }[];
}

export interface PhraseFixture {
    /** `total_hits` for the phrase; items are generated on demand per page. */
    readonly total: number;
    /** HTTP statuses to answer before the first success (e.g. `[503, 503, 503]` → never succeeds within 2 retries); `0` aborts the connection. */
    readonly failFirst?: readonly number[];
    /** Milliseconds to hold every answer. */
    readonly delayMs?: number;
}

export interface NasaMock {
    /** Every search request the app made, in order. */
    readonly requests: { phrase: string; page: number }[];
    /** Count of search requests for one phrase. */
    requestsFor(phrase: string): number;
    /** Change a phrase's behaviour mid-test (e.g. stop failing). */
    set(phrase: string, fixture: PhraseFixture): void;
}

const ASSETS = 'https://images-assets.nasa.gov/image';
const PAGE_SIZE = 50;

/** 1×1 transparent PNG, so thumbnails "load" without a network. */
const PIXEL = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
);

function item(phrase: string, index: number): NasaItem {
    const id = `${phrase.replace(/\s+/g, '-')}-${index}`;
    return {
        data: [
            {
                nasa_id: id,
                title: `${phrase} image ${index}`,
                date_created: '2020-01-01T00:00:00Z',
                center: 'JPL',
            },
        ],
        links: [
            { href: `${ASSETS}/${id}/${id}~thumb.jpg`, rel: 'preview', render: 'image', width: 640, height: 480 },
            { href: `${ASSETS}/${id}/${id}~medium.jpg`, rel: 'alternate', render: 'image', width: 1024, height: 768 },
        ],
    };
}

/**
 * Routes every NASA call of the page to deterministic answers. Phrases not
 * listed answer zero matches, so the empty state is the default.
 */
export async function mockNasa(page: Page, phrases: Record<string, PhraseFixture>): Promise<NasaMock> {
    const fixtures = new Map(Object.entries(phrases));
    const pendingFailures = new Map<string, number[]>();
    const requests: { phrase: string; page: number }[] = [];

    await page.route('https://images-api.nasa.gov/search**', async (route: Route) => {
        const url = new URL(route.request().url());
        const phrase = url.searchParams.get('q') ?? '';
        const pageNumber = Number(url.searchParams.get('page') ?? '1');
        requests.push({ phrase, page: pageNumber });

        const fixture = fixtures.get(phrase) ?? { total: 0 };
        if (fixture.delayMs) await new Promise(resolve => setTimeout(resolve, fixture.delayMs));

        const failures = pendingFailures.get(phrase) ?? [...(fixture.failFirst ?? [])];
        pendingFailures.set(phrase, failures);
        const status = failures.shift();
        if (status === 0) {
            await route.abort('failed');
            return;
        }
        if (status !== undefined) {
            await route.fulfill({
                status,
                contentType: 'application/json',
                body: JSON.stringify({ reason: 'mocked failure' }),
            });
            return;
        }

        const first = (pageNumber - 1) * PAGE_SIZE;
        const count = Math.max(0, Math.min(PAGE_SIZE, fixture.total - first));
        const items = Array.from({ length: count }, (_, i) => item(phrase, first + i));
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ collection: { version: '1.1', metadata: { total_hits: fixture.total }, items } }),
        });
    });

    await page.route('https://images-assets.nasa.gov/**', route =>
        route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL }),
    );

    return {
        requests,
        requestsFor: phrase => requests.filter(r => r.phrase === phrase).length,
        set: (phrase, fixture) => {
            fixtures.set(phrase, fixture);
            pendingFailures.delete(phrase);
        },
    };
}
