import { deflateSync } from 'node:zlib';

import { BrowserContext, Page, Route } from '@playwright/test';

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
    /** The viewer picture's size for this phrase's results; `VIEWER_IMAGE` when absent. */
    readonly image?: { readonly width: number; readonly height: number };
    /**
     * As about 2 in 400 real items: the `~medium` link carries no width/height and only the preview is
     * sized — at half the picture's size, so with its proportions (FR-002, owner decision 2026-12-03).
     */
    readonly sizedOnlyOnPreview?: boolean;
}

export interface NasaMock {
    /** Every search request the app made, in order (lookups by id are in `lookups`). */
    readonly requests: { phrase: string; page: number }[];
    /** Annotated-images D1: every lookup by `nasa_id` the app made, in order. */
    readonly lookups: string[];
    /**
     * Annotated-images: how the library answers a lookup of `id` — `found` (an image of a phrase fixture,
     * or one added with a title), `missing` (the library no longer has it), or HTTP statuses to answer
     * before the first success (`0` aborts the connection), as `failFirst`.
     */
    setLookup(id: string, answer: LookupFixture): void;
    /** Count of search requests for one phrase. */
    requestsFor(phrase: string): number;
    /** Change a phrase's behaviour mid-test (e.g. stop failing). */
    set(phrase: string, fixture: PhraseFixture): void;
}

/** Annotated-images: what a lookup by id answers; ids of phrase fixtures are found by default. */
export type LookupFixture =
    | {
          readonly kind: 'found';
          readonly title?: string;
          readonly failFirst?: readonly number[];
          readonly delayMs?: number;
      }
    | { readonly kind: 'missing' };

const ASSETS = 'https://images-assets.nasa.gov/image';

/** The size of the viewer picture every result offers (`~medium`), served at exactly that size. */
export const VIEWER_IMAGE = { width: 400, height: 300 } as const;
const PAGE_SIZE = 50;

/** 1×1 transparent PNG, so thumbnails "load" without a network. */
export const PIXEL = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
);

function item(phrase: string, index: number, fixture: PhraseFixture, id = idOf(phrase, index)): NasaItem {
    const image = fixture.image ?? VIEWER_IMAGE;
    const preview = fixture.sizedOnlyOnPreview
        ? { width: Math.round(image.width / 2), height: Math.round(image.height / 2) }
        : { width: 640, height: 480 };
    const medium = fixture.sizedOnlyOnPreview ? {} : { width: image.width, height: image.height };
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
            { href: `${ASSETS}/${id}/${id}~thumb.jpg`, rel: 'preview', render: 'image', ...preview },
            { href: `${ASSETS}/${id}/${id}~medium.jpg`, rel: 'alternate', render: 'image', ...medium },
        ],
    };
}

function retitled(found: NasaItem, title: string | undefined): NasaItem {
    if (title === undefined) return found;
    const [entry] = found.data;
    return { ...found, data: [{ ...entry, title }] };
}

function idOf(phrase: string, index: number): string {
    return `${phrase.replace(/\s+/g, '-')}-${index}`;
}

/**
 * Routes every NASA call of the page to deterministic answers. Phrases not
 * listed answer zero matches, so the empty state is the default. A browser
 * context may be given instead of a page: under a service worker the
 * worker makes the requests, and only the context's routes see them
 * (platform/pwa).
 */
export async function mockNasa(page: Page | BrowserContext, phrases: Record<string, PhraseFixture>): Promise<NasaMock> {
    const fixtures = new Map(Object.entries(phrases));
    /** The picture size each phrase promises, looked up by the asset URL's id (`<phrase>-<n>`). */
    const sizeOf = (url: string): { width: number; height: number } => {
        for (const [phrase, fixture] of fixtures) {
            if (url.includes(`/${phrase.replace(/\s+/g, '-')}-`)) return fixture.image ?? VIEWER_IMAGE;
        }
        return VIEWER_IMAGE;
    };
    const pendingFailures = new Map<string, number[]>();
    const requests: { phrase: string; page: number }[] = [];
    const lookups: string[] = [];
    const lookupFixtures = new Map<string, LookupFixture>();
    const pendingLookupFailures = new Map<string, number[]>();

    /** The item a phrase fixture would list under `id`, if any (`<phrase>-<n>` with `n` below its total). */
    const fromPhrases = (id: string): NasaItem | null => {
        for (const [phrase, fixture] of fixtures) {
            const prefix = `${phrase.replace(/\s+/g, '-')}-`;
            if (!id.startsWith(prefix)) continue;
            const index = Number(id.slice(prefix.length));
            if (!Number.isInteger(index) || index < 0 || index >= fixture.total) continue;
            return item(phrase, index, fixture);
        }
        return null;
    };

    /** Annotated-images D1: `?nasa_id=<id>&media_type=image` — a text search, so a near id comes first. */
    async function answerLookup(route: Route, id: string): Promise<void> {
        lookups.push(id);
        const fixture = lookupFixtures.get(id) ?? { kind: 'found' };
        const respond = async (items: NasaItem[]): Promise<void> =>
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                headers: { 'access-control-allow-origin': '*' },
                body: JSON.stringify({
                    collection: { version: '1.1', metadata: { total_hits: items.length }, items },
                }),
            });
        if (fixture.kind === 'missing') {
            await respond([]);
            return;
        }
        if (fixture.delayMs) await new Promise(resolve => setTimeout(resolve, fixture.delayMs));
        const failures = pendingLookupFailures.get(id) ?? [...(fixture.failFirst ?? [])];
        pendingLookupFailures.set(id, failures);
        const status = failures.shift();
        if (status === 0) {
            await route.abort('failed');
            return;
        }
        if (status !== undefined) {
            await route.fulfill({ status, contentType: 'application/json', body: '{"reason":"mocked failure"}' });
            return;
        }
        const exact = retitled(fromPhrases(id) ?? item('lookup', 0, { total: 1 }, id), fixture.title);
        // The library's search by id matches text: another id may come first; only the exact one counts.
        const near = item('lookup', 0, { total: 1 }, `${id}-B`);
        await respond([near, exact]);
    }

    await page.route('https://images-api.nasa.gov/search**', async (route: Route) => {
        const url = new URL(route.request().url());
        const lookupId = url.searchParams.get('nasa_id');
        if (lookupId !== null) {
            await answerLookup(route, lookupId);
            return;
        }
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
        const items = Array.from({ length: count }, (_, i) => item(phrase, first + i, fixture));
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ collection: { version: '1.1', metadata: { total_hits: fixture.total }, items } }),
        });
    });

    // Thumbnails are a 1×1 pixel; the viewer picture has the size its link promises, so the editor's
    // frame (the picture's natural size) matches the search result, as with the real source.
    await page.route('https://images-assets.nasa.gov/**', route =>
        route.fulfill({
            status: 200,
            contentType: 'image/png',
            body: route.request().url().includes('~medium') ? viewerPicture(sizeOf(route.request().url())) : PIXEL,
        }),
    );

    return {
        requests,
        lookups,
        setLookup: (id, answer) => {
            lookupFixtures.set(id, answer);
            pendingLookupFailures.delete(id);
        },
        requestsFor: phrase => requests.filter(r => r.phrase === phrase).length,
        set: (phrase, fixture) => {
            fixtures.set(phrase, fixture);
            pendingFailures.delete(phrase);
        },
    };
}

const viewerPngs = new Map<string, Buffer>();

/** A solid dark PNG of the promised size, built once per size — no binary fixture in the repository. */
export function viewerPicture({ width, height }: { width: number; height: number }): Buffer {
    const key = `${width}x${height}`;
    let png = viewerPngs.get(key);
    if (!png) {
        png = solidPng(width, height, [24, 32, 56]);
        viewerPngs.set(key, png);
    }
    return png;
}

function solidPng(width: number, height: number, [r, g, b]: readonly [number, number, number]): Buffer {
    const row = Buffer.alloc(1 + width * 3); // filter byte 0, then RGB triples
    for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
    const pixels = Buffer.concat(Array.from({ length: height }, () => row));
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8); // 8-bit depth, truecolour, default compression/filter, no interlace
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(pixels)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

function chunk(type: string, data: Buffer): Buffer {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([length, body, crc]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes: Buffer): number {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}
