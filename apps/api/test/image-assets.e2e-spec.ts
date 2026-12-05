import request from 'supertest';

import type { AssetFetchResult } from '../src/modules/image-assets/index.js';

import { FakeNasaAssetSource } from './support/fake-nasa-asset-source.js';
import { createTestApp, newSource, type TestApp } from './support/test-app.js';

const ASSETS = '/api/v1/image-assets';
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

/** Reads a response body as raw bytes, whatever its type. */
function asBytes(req: request.Test): request.Test {
    return req.buffer(true).parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
    });
}

describe('Image assets (e2e)', () => {
    let t: TestApp;
    let nasa: FakeNasaAssetSource;

    beforeAll(async () => {
        nasa = new FakeNasaAssetSource();
        t = await createTestApp({ nasaAssetSource: nasa });
    });
    afterAll(() => t.close());

    beforeEach(() => {
        nasa.answer({ kind: 'ok', contentType: 'image/jpeg', bytes: new Uint8Array(JPEG_BYTES) });
        nasa.urls.length = 0;
    });

    function get(path: string, source = newSource()): request.Test {
        return request(t.app.getHttpServer()).get(`${ASSETS}/${path}`).set('X-Forwarded-For', source);
    }

    describe('200', () => {
        it('FR-011: answers the image bytes unwrapped, with its type, length and cache headers', async () => {
            const res = await asBytes(get('PIA12235/PIA12235~thumb.jpg'));

            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toBe('image/jpeg');
            expect(res.headers['content-length']).toBe(String(JPEG_BYTES.length));
            expect(res.headers['cache-control']).toBe('public, max-age=86400, immutable');
            expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
            expect(res.headers['x-content-type-options']).toBe('nosniff');
            expect(res.headers['set-cookie']).toBeUndefined();
            expect(Buffer.isBuffer(res.body) && res.body.equals(JPEG_BYTES)).toBe(true);
            expect(nasa.urls.map(String)).toEqual(['https://images-assets.nasa.gov/image/PIA12235/PIA12235~thumb.jpg']);
        });

        it('FR-011: a NASA id with spaces reaches NASA as one encoded segment', async () => {
            nasa.answer({ kind: 'ok', contentType: 'image/png', bytes: new Uint8Array([1, 2, 3]) });

            const res = await asBytes(get('Apollo%2011%20view/Apollo%2011%20view~small.png'));

            expect(res.status).toBe(200);
            expect(res.headers['content-type']).toBe('image/png');
            expect(nasa.urls[0]?.pathname).toBe('/image/Apollo%2011%20view/Apollo%2011%20view~small.png');
        });
    });

    describe('422', () => {
        it.each([
            ['a file name that is not an image asset', 'PIA1/metadata.json', 'fileName'],
            ['a video', 'PIA1/PIA1~orig.mp4', 'fileName'],
            ['an encoded slash in the NASA id', 'a%2F..%2Fb/x~thumb.jpg', 'nasaId'],
            ['an encoded parent step as the NASA id', '%2e%2e/x~thumb.jpg', 'nasaId'],
            ['an encoded backslash in the file name', 'PIA1/..%5Cx~thumb.jpg', 'fileName'],
            ['a control character in the NASA id', 'PIA%0A1/PIA1~thumb.jpg', 'nasaId'],
            ['a NASA id over 200 characters', `${'a'.repeat(201)}/x~thumb.jpg`, 'nasaId'],
        ])(
            'FR-011: refuses %s with validation.failed and its details, and NASA is never asked',
            async (_case, path, field) => {
                const res = await get(path);

                expect(res.status).toBe(422);
                expect(res.body).toEqual({
                    error: {
                        code: 'validation.failed',
                        message: 'The request is not valid.',
                        details: expect.any(Array),
                    },
                });
                const details: unknown[] = res.body.error.details;
                expect(details.length).toBeGreaterThan(0);
                for (const detail of details) expect(detail).toEqual({ path: field, message: expect.any(String) });
                expect(res.headers['cache-control']).toBe('no-store');
                expect(nasa.urls).toEqual([]);
            },
        );
    });

    describe('upstream outcomes', () => {
        it.each<[string, AssetFetchResult, number, string]>([
            ['a 404', { kind: 'status', status: 404 }, 404, 'image-assets.not-found'],
            ['a 403 (S3 for a missing key)', { kind: 'status', status: 403 }, 404, 'image-assets.not-found'],
            ['an image over the size limit', { kind: 'too-large' }, 413, 'image-assets.too-large'],
            ['a 5xx', { kind: 'status', status: 503 }, 502, 'image-assets.upstream-failed'],
            ['a refused redirect', { kind: 'failed', stage: 'request' }, 502, 'image-assets.upstream-failed'],
            ['a redirect without a Location', { kind: 'status', status: 302 }, 502, 'image-assets.upstream-failed'],
            [
                'a type that is not an image',
                { kind: 'ok', contentType: 'text/html', bytes: new Uint8Array([60]) },
                502,
                'image-assets.upstream-failed',
            ],
            ['a broken body', { kind: 'failed', stage: 'body' }, 502, 'image-assets.upstream-failed'],
            ['no answer in time', { kind: 'timeout' }, 504, 'image-assets.upstream-timeout'],
        ])(
            'FR-011: %s is answered in the error envelope with its status and code, never cached',
            async (_case, result, status, code) => {
                nasa.answer(result);

                const res = await get('PIA1/PIA1~thumb.jpg');

                expect(res.status).toBe(status);
                expect(res.headers['content-type']).toMatch(/^application\/json/);
                expect(res.headers['cache-control']).toBe('no-store');
                expect(res.body).toEqual({ error: { code, message: expect.any(String) } });
            },
        );
    });
});

describe('Image assets per-IP limit (e2e)', () => {
    let t: TestApp;
    let nasa: FakeNasaAssetSource;

    beforeAll(async () => {
        nasa = new FakeNasaAssetSource();
        nasa.answer({ kind: 'ok', contentType: 'image/gif', bytes: new Uint8Array([0x47, 0x49, 0x46]) });
        t = await createTestApp({ nasaAssetSource: nasa, imageAssetsPerMinute: 2 });
    });
    afterAll(() => t.close());

    it('FR-011: over IMAGE_ASSETS_PER_MINUTE, an IP gets 429 image-assets.too-many-requests with Retry-After; another IP still saves', async () => {
        const server = t.app.getHttpServer();
        const source = newSource();
        const save = (from: string): request.Test =>
            request(server).get(`${ASSETS}/PIA1/PIA1~orig.gif`).set('X-Forwarded-For', from);
        await save(source).expect(200);
        t.clock.advance(20_000);
        await save(source).expect(200);

        const refused = await save(source);

        expect(refused.status).toBe(429);
        expect(refused.headers['retry-after']).toBe('40');
        expect(refused.body).toEqual({
            error: {
                code: 'image-assets.too-many-requests',
                message: expect.any(String),
                details: { retryAfterSeconds: 40 },
            },
        });
        expect(nasa.urls).toHaveLength(2);
        await save(newSource()).expect(200);
    });
});

/** Waits until `condition` holds, polling — for requests the test keeps in flight. */
async function until(condition: () => boolean, what: string): Promise<void> {
    const deadline = Date.now() + 2000;
    while (!condition()) {
        if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
        await new Promise(resolve => setTimeout(resolve, 5));
    }
}

describe('Image assets in flight (e2e)', () => {
    const GIF: AssetFetchResult = { kind: 'ok', contentType: 'image/gif', bytes: new Uint8Array([0x47, 0x49, 0x46]) };
    let t: TestApp;
    let nasa: FakeNasaAssetSource;

    async function start(global: number, perIp: number): Promise<void> {
        nasa = new FakeNasaAssetSource();
        nasa.answer(GIF);
        nasa.hold();
        t = await createTestApp({ nasaAssetSource: nasa, imageAssetsInFlight: { global, perIp } });
    }
    afterEach(() => t.close());

    function save(from: string): request.Test {
        return request(t.app.getHttpServer()).get(`${ASSETS}/PIA1/PIA1~orig.gif`).set('X-Forwarded-For', from);
    }

    /** Sends a save and keeps it in flight; the promise settles when the fake lets it finish. */
    function inFlight(from: string): Promise<request.Response> {
        return save(from).then(res => res);
    }

    function expectInFlightRefusal(res: request.Response): void {
        expect(res.status).toBe(429);
        expect(res.headers['retry-after']).toBe('2');
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
            error: {
                code: 'image-assets.too-many-in-flight',
                message: expect.any(String),
                details: { retryAfterSeconds: 2 },
            },
        });
    }

    it('review 2026-12-05: an IP with IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP fetches open gets 429 on the next, and saves again once one ends', async () => {
        await start(10, 2);
        const source = newSource();
        const first = inFlight(source);
        const second = inFlight(source);
        await until(() => nasa.held.length === 2, 'two fetches in flight');

        expectInFlightRefusal(await save(source));
        expect(nasa.urls).toHaveLength(2);

        nasa.finishOne();
        expect((await first).status).toBe(200);
        nasa.answer(GIF);
        await save(source).expect(200);
        nasa.finishOne();
        expect((await second).status).toBe(200);
    });

    it('review 2026-12-05: with IMAGE_ASSETS_MAX_IN_FLIGHT fetches open from all IPs, a new IP gets 429 too', async () => {
        await start(2, 2);
        const pending = [inFlight(newSource()), inFlight(newSource())];
        await until(() => nasa.held.length === 2, 'two fetches in flight');

        expectInFlightRefusal(await save(newSource()));

        nasa.finishOne();
        nasa.finishOne();
        for (const res of await Promise.all(pending)) expect(res.status).toBe(200);
    });

    it('review 2026-12-05: a client that goes away frees its fetch and its slot at once', async () => {
        await start(1, 1);
        const source = newSource();
        const dropped = save(source)
            .timeout(100)
            .then(
                () => 'answered',
                () => 'dropped',
            );
        await until(() => nasa.held.length === 1, 'a fetch in flight');
        const [held] = nasa.held;

        expect(await dropped).toBe('dropped');
        await until(() => nasa.held.length === 0, 'the dropped fetch to end');
        expect(held?.clientGone?.aborted).toBe(true);

        nasa.answer(GIF);
        await save(source).expect(200);
    });
});

describe('Image assets in Swagger (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        // NASA answers 404: the pattern test below only needs the route past its schema.
        t = await createTestApp({ withDocs: true, nasaAssetSource: new FakeNasaAssetSource() });
    });
    afterAll(() => t.close());

    it('FR-011: Swagger lists the route with its image answer and every error code', async () => {
        const res = await request(t.app.getHttpServer()).get('/docs-json');
        const operation: unknown = res.body?.paths?.['/api/v1/image-assets/{nasaId}/{fileName}']?.get;
        const text = JSON.stringify(operation);

        expect(operation).toBeDefined();
        expect(Object.keys(res.body.paths['/api/v1/image-assets/{nasaId}/{fileName}'].get.responses).sort()).toEqual([
            '200',
            '404',
            '413',
            '422',
            '429',
            '502',
            '504',
        ]);
        expect(
            Object.keys(res.body.paths['/api/v1/image-assets/{nasaId}/{fileName}'].get.responses['200'].content),
        ).toEqual(['image/jpeg', 'image/png', 'image/gif']);
        for (const code of [
            'validation.failed',
            'image-assets.not-found',
            'image-assets.too-large',
            'image-assets.too-many-requests',
            'http.too-many-requests',
            'image-assets.upstream-failed',
            'image-assets.upstream-timeout',
        ]) {
            expect(text, code).toContain(code);
        }
    });

    it('review 2026-12-05: the published fileName pattern accepts and refuses exactly what the route does, in any case', async () => {
        const res = await request(t.app.getHttpServer()).get('/docs-json');
        const parameters: unknown = res.body?.paths?.['/api/v1/image-assets/{nasaId}/{fileName}']?.get?.parameters;
        const fileName = Array.isArray(parameters)
            ? parameters.find(
                  (p: unknown) => typeof p === 'object' && p !== null && 'name' in p && p.name === 'fileName',
              )
            : undefined;
        const pattern: unknown = fileName?.schema?.pattern;
        expect(typeof pattern).toBe('string');
        const published = new RegExp(String(pattern));

        for (const accepted of ['PIA1~thumb.jpg', 'PIA1~ORIG.JPG', 'a b~Medium.Jpeg', 'x~LARGE.PNG', 'x~small.GIF']) {
            expect(published.test(accepted), accepted).toBe(true);
            const route = await request(t.app.getHttpServer()).get(`${ASSETS}/PIA1/${encodeURIComponent(accepted)}`);
            expect(route.status, accepted).toBe(404);
        }
        for (const refused of [
            'metadata.json',
            'PIA1~orig.tif',
            'PIA1~preview.jpg',
            'a/b~thumb.jpg',
            'PIA1~thumb.jpg.exe',
        ]) {
            expect(published.test(refused), refused).toBe(false);
        }
    });
});
