import { HttpStatus, Logger } from '@nestjs/common';

import { FakeClock } from '../../../test/support/fake-clock.js';
import { AppException } from '../../common/errors/app.exception.js';

import { ImageAssetFetchSlots } from './image-asset-fetch-slots.js';
import { ImageAssetLimiter } from './image-asset-limiter.js';
import { ImageAssetsErrorCode } from './image-assets.errors.js';
import { ImageAssetsService } from './image-assets.service.js';
import { type AssetFetchResult, NasaAssetSource } from './nasa-asset-source.js';

/** Answers every fetch with the result the test set, and remembers the URLs it was asked for. */
class FakeNasaAssetSource extends NasaAssetSource {
    readonly urls: URL[] = [];
    readonly signals: (AbortSignal | undefined)[] = [];
    private failure: Error | undefined;

    constructor(private result: AssetFetchResult) {
        super();
    }

    answer(result: AssetFetchResult): void {
        this.result = result;
        this.failure = undefined;
    }

    /** The next fetches throw — a bug, not an upstream answer. */
    fail(error: Error): void {
        this.failure = error;
    }

    fetch(url: URL, clientGone?: AbortSignal): Promise<AssetFetchResult> {
        this.urls.push(url);
        this.signals.push(clientGone);
        return this.failure === undefined ? Promise.resolve(this.result) : Promise.reject(this.failure);
    }
}

const IP = '10.0.0.1';
const BYTES = new Uint8Array([0xff, 0xd8, 0xff]);
const JPEG: AssetFetchResult = { kind: 'ok', contentType: 'image/jpeg', bytes: BYTES };

/** The status and code of the `AppException` a call rejects with. */
async function refusal(call: Promise<unknown>): Promise<{ status: number; code: string }> {
    try {
        await call;
    } catch (error: unknown) {
        if (error instanceof AppException) return { status: error.getStatus(), code: error.code };
        throw error;
    }
    throw new Error('expected the call to be refused');
}

describe('ImageAssetsService', () => {
    let source: FakeNasaAssetSource;
    let service: ImageAssetsService;

    beforeEach(() => {
        source = new FakeNasaAssetSource(JPEG);
        service = new ImageAssetsService(
            source,
            new ImageAssetLimiter(new FakeClock(), 1000),
            new ImageAssetFetchSlots({ global: 100, perIp: 100 }),
        );
        vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    describe('the upstream URL', () => {
        it('FR-011: fetches /image/<nasaId>/<fileName> from the NASA asset host', async () => {
            await service.fetch({ nasaId: 'PIA12235', fileName: 'PIA12235~thumb.jpg' }, IP);

            expect(source.urls.map(String)).toEqual([
                'https://images-assets.nasa.gov/image/PIA12235/PIA12235~thumb.jpg',
            ]);
        });

        it('FR-011: encodes each name as one path segment — spaces, %, ?, # and an encoded slash stay inside it', async () => {
            await service.fetch({ nasaId: 'Apollo 11 #1?%2F', fileName: 'a b%2e%2e~orig.jpg' }, IP);

            const [url] = source.urls;
            expect(url?.origin).toBe('https://images-assets.nasa.gov');
            expect(url?.pathname).toBe('/image/Apollo%2011%20%231%3F%252F/a%20b%252e%252e~orig.jpg');
            expect(url?.search).toBe('');
            expect(url?.hash).toBe('');
        });

        it.each([
            ['a parent step', '..'],
            ['a current-directory step', '.'],
        ])(
            'FR-011: a name the built URL would fold away (%s) is refused as not found, and NASA is never asked',
            async (_case, nasaId) => {
                expect(await refusal(service.fetch({ nasaId, fileName: 'x~thumb.jpg' }, IP))).toEqual({
                    status: HttpStatus.NOT_FOUND,
                    code: ImageAssetsErrorCode.NotFound,
                });
                expect(source.urls).toEqual([]);
            },
        );
    });

    describe('the image', () => {
        it('FR-011: answers the bytes and the upstream type', async () => {
            await expect(service.fetch({ nasaId: 'PIA1', fileName: 'PIA1~thumb.jpg' }, IP)).resolves.toEqual({
                contentType: 'image/jpeg',
                bytes: BYTES,
            });
        });

        it.each([
            ['PIA1~thumb.jpg', 'image/jpeg'],
            ['PIA1~thumb.JPEG', 'image/jpeg'],
            ['PIA1~small.png', 'image/png'],
            ['PIA1~orig.gif', 'image/gif'],
            ['PIA1~orig.gif', 'IMAGE/GIF; charset=binary'],
        ])('FR-011: accepts %s sent as %s', async (fileName, contentType) => {
            source.answer({ kind: 'ok', contentType, bytes: BYTES });

            const asset = await service.fetch({ nasaId: 'PIA1', fileName }, IP);

            expect(asset.contentType).toBe(contentType.split(';')[0]?.trim().toLowerCase());
        });

        it.each([
            ['a type that is not an allowed image', 'PIA1~thumb.jpg', 'image/svg+xml'],
            ['HTML', 'PIA1~thumb.jpg', 'text/html'],
            ['a type of another family than the extension', 'PIA1~thumb.jpg', 'image/png'],
            ['no type at all', 'PIA1~thumb.jpg', null],
        ])('FR-011: refuses %s as an upstream failure', async (_case, fileName, contentType) => {
            source.answer({ kind: 'ok', contentType, bytes: BYTES });

            expect(await refusal(service.fetch({ nasaId: 'PIA1', fileName }, IP))).toEqual({
                status: HttpStatus.BAD_GATEWAY,
                code: ImageAssetsErrorCode.UpstreamFailed,
            });
        });

        it('FR-011: refuses an empty body as an upstream failure', async () => {
            source.answer({ kind: 'ok', contentType: 'image/jpeg', bytes: new Uint8Array(0) });

            expect(await refusal(service.fetch({ nasaId: 'PIA1', fileName: 'PIA1~thumb.jpg' }, IP))).toEqual({
                status: HttpStatus.BAD_GATEWAY,
                code: ImageAssetsErrorCode.UpstreamFailed,
            });
        });
    });

    describe('upstream failures', () => {
        it.each<[string, AssetFetchResult, HttpStatus, ImageAssetsErrorCode]>([
            ['a 404', { kind: 'status', status: 404 }, HttpStatus.NOT_FOUND, ImageAssetsErrorCode.NotFound],
            [
                'a 403 (S3 for a missing key)',
                { kind: 'status', status: 403 },
                HttpStatus.NOT_FOUND,
                ImageAssetsErrorCode.NotFound,
            ],
            ['a 500', { kind: 'status', status: 500 }, HttpStatus.BAD_GATEWAY, ImageAssetsErrorCode.UpstreamFailed],
            ['a 503', { kind: 'status', status: 503 }, HttpStatus.BAD_GATEWAY, ImageAssetsErrorCode.UpstreamFailed],
            [
                'a redirect without a Location',
                { kind: 'status', status: 302 },
                HttpStatus.BAD_GATEWAY,
                ImageAssetsErrorCode.UpstreamFailed,
            ],
            [
                'another 4xx',
                { kind: 'status', status: 429 },
                HttpStatus.BAD_GATEWAY,
                ImageAssetsErrorCode.UpstreamFailed,
            ],
            [
                'a refused redirect or a network failure',
                { kind: 'failed', stage: 'request' },
                HttpStatus.BAD_GATEWAY,
                ImageAssetsErrorCode.UpstreamFailed,
            ],
            [
                'a broken body',
                { kind: 'failed', stage: 'body' },
                HttpStatus.BAD_GATEWAY,
                ImageAssetsErrorCode.UpstreamFailed,
            ],
            [
                'an image over the limit',
                { kind: 'too-large' },
                HttpStatus.PAYLOAD_TOO_LARGE,
                ImageAssetsErrorCode.TooLarge,
            ],
            [
                'no answer in time',
                { kind: 'timeout' },
                HttpStatus.GATEWAY_TIMEOUT,
                ImageAssetsErrorCode.UpstreamTimeout,
            ],
        ])('FR-011: %s is answered %i', async (_case, result, status, code) => {
            source.answer(result);

            expect(await refusal(service.fetch({ nasaId: 'PIA1', fileName: 'PIA1~thumb.jpg' }, IP))).toEqual({
                status,
                code,
            });
        });

        it('FR-011: logs a failure with the NASA id, the upstream status and the time taken — nothing else', async () => {
            const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
            source.answer({ kind: 'status', status: 503 });

            await refusal(service.fetch({ nasaId: 'PIA1', fileName: 'PIA1~thumb.jpg' }, IP));

            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0]?.[0]).toMatch(/^Image asset "PIA1" failed: upstream 503 after \d+ ms$/);
        });
    });

    describe('the per-IP limit', () => {
        it('FR-011: refuses a save over IMAGE_ASSETS_PER_MINUTE with 429 and Retry-After, and NASA is not asked', async () => {
            const clock = new FakeClock();
            service = new ImageAssetsService(
                source,
                new ImageAssetLimiter(clock, 2),
                new ImageAssetFetchSlots({ global: 100, perIp: 100 }),
            );
            await service.fetch({ nasaId: 'PIA1', fileName: 'PIA1~thumb.jpg' }, IP);
            clock.advance(15_000);
            await service.fetch({ nasaId: 'PIA2', fileName: 'PIA2~thumb.jpg' }, IP);

            const refused = service.fetch({ nasaId: 'PIA3', fileName: 'PIA3~thumb.jpg' }, IP);

            await expect(refused).rejects.toMatchObject({
                code: ImageAssetsErrorCode.TooManyRequests,
                headers: { 'Retry-After': '45' },
                details: { retryAfterSeconds: 45 },
            });
            expect(source.urls).toHaveLength(2);
            await expect(
                service.fetch({ nasaId: 'PIA3', fileName: 'PIA3~thumb.jpg' }, '10.0.0.2'),
            ).resolves.toMatchObject({ contentType: 'image/jpeg' });
        });
    });

    describe('fetches in flight', () => {
        const PARAMS = { nasaId: 'PIA1', fileName: 'PIA1~thumb.jpg' };
        let slots: ImageAssetFetchSlots;
        let limiter: ImageAssetLimiter;

        beforeEach(() => {
            slots = new ImageAssetFetchSlots({ global: 3, perIp: 1 });
            limiter = new ImageAssetLimiter(new FakeClock(), 1000);
            service = new ImageAssetsService(source, limiter, slots);
        });

        it('review 2026-12-05: over a cap, refuses with 429 image-assets.too-many-in-flight and Retry-After — NASA is not asked, the minute quota is not spent', async () => {
            const taken = slots.acquire(IP);
            const take = vi.spyOn(limiter, 'take');

            await expect(service.fetch(PARAMS, IP)).rejects.toMatchObject({
                code: ImageAssetsErrorCode.TooManyInFlight,
                headers: { 'Retry-After': '2' },
                details: { retryAfterSeconds: 2 },
            });
            expect(await refusal(service.fetch(PARAMS, IP))).toEqual({
                status: HttpStatus.TOO_MANY_REQUESTS,
                code: ImageAssetsErrorCode.TooManyInFlight,
            });
            expect(source.urls).toEqual([]);
            expect(take).not.toHaveBeenCalled();
            expect(taken.allowed).toBe(true);
        });

        it.each<[string, AssetFetchResult]>([
            ['an image', JPEG],
            ['an upstream error', { kind: 'status', status: 503 }],
            ['a timeout', { kind: 'timeout' }],
            ['an image over the limit', { kind: 'too-large' }],
            ['a client that went away', { kind: 'aborted' }],
        ])('review 2026-12-05: the slot is released after %s', async (_case, result) => {
            source.answer(result);

            await service.fetch(PARAMS, IP).catch(() => undefined);

            expect(slots.inFlight()).toBe(0);
        });

        it('review 2026-12-05: the slot is released when the source throws, and the error is not swallowed', async () => {
            source.fail(new TypeError('a bug'));

            await expect(service.fetch(PARAMS, IP)).rejects.toThrow('a bug');
            expect(slots.inFlight()).toBe(0);
        });

        it('review 2026-12-05: the slot is released when the minute limit refuses, and when the built URL fails its check', async () => {
            vi.spyOn(limiter, 'take').mockReturnValueOnce({ allowed: false, retryAfterMs: 5000 });
            await expect(service.fetch(PARAMS, IP)).rejects.toMatchObject({
                code: ImageAssetsErrorCode.TooManyRequests,
            });
            expect(slots.inFlight()).toBe(0);

            await expect(service.fetch({ nasaId: '..', fileName: 'x~thumb.jpg' }, IP)).rejects.toMatchObject({
                code: ImageAssetsErrorCode.NotFound,
            });
            expect(slots.inFlight()).toBe(0);
        });

        it('review 2026-12-05: passes the client-gone signal to the source', async () => {
            const client = new AbortController();

            await service.fetch(PARAMS, IP, client.signal);

            expect(source.signals).toEqual([client.signal]);
        });

        it('review 2026-12-05: a client that went away is logged as such', async () => {
            const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
            source.answer({ kind: 'aborted' });

            await service.fetch(PARAMS, IP).catch(() => undefined);

            expect(warn.mock.calls[0]?.[0]).toMatch(/^Image asset "PIA1" failed: client went away after \d+ ms$/);
        });
    });
});
