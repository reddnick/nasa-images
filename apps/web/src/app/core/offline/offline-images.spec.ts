import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { DEFAULT_OFFLINE_CONFIG, OFFLINE_CONFIG } from '../config/offline-config.token';
import { AppLogger } from '../logging/app-logger';

import { OfflineImages } from './offline-images';
import { OfflineStore } from './offline-store';
import { offlineKey } from './offline.models';

const ASSET = 'https://images-assets.nasa.gov/image/PIA%2012/PIA%2012~thumb.jpg';
const PROXIED = '/api/v1/image-assets/PIA%2012/PIA%2012~thumb.jpg';

describe('OfflineImages', () => {
    let images: OfflineImages;
    let store: OfflineStore;
    let backend: HttpTestingController;
    let urls: { createObjectURL: ReturnType<typeof vi.fn>; revokeObjectURL: ReturnType<typeof vi.fn> };
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        let made = 0;
        urls = { createObjectURL: vi.fn(() => `blob:saved-${++made}`), revokeObjectURL: vi.fn() };
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: DOCUMENT, useValue: { defaultView: { indexedDB: new IDBFactory(), URL: urls } } },
                { provide: AppLogger, useValue: logger },
                { provide: OFFLINE_CONFIG, useValue: { ...DEFAULT_OFFLINE_CONFIG, downloadTimeoutMs: 50 } },
            ],
        });
        images = TestBed.inject(OfflineImages);
        store = TestBed.inject(OfflineStore);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => backend.verify());

    function jpeg(bytes = 10): Blob {
        return new Blob(['x'.repeat(bytes)], { type: 'image/jpeg' });
    }

    function proxied(): TestRequest[] {
        return backend.match(request => request.url.startsWith('/api/v1/image-assets/'));
    }

    /** Lets every pending promise step run, so the downloads that may start have started. */
    function settle(): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, 0));
    }

    /** The download starts after a free slot is taken: wait for the request to appear. */
    function nextRequest(url = PROXIED): Promise<TestRequest> {
        return vi.waitFor(() => backend.expectOne(url));
    }

    it('FR-011: downloads a NASA asset through the same-origin proxy and saves it', async () => {
        const saved = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        const request = await nextRequest();
        expect(request.request.method).toBe('GET');
        expect(request.request.responseType).toBe('blob');
        request.flush(jpeg(10));

        expect(await saved).toBe(true);
        const record = await store.read(offlineKey.thumbnail(ASSET));
        expect(record?.entry).toMatchObject({ kind: 'thumbnail', url: ASSET, bytes: 10 });
        expect(record?.payload).toBeInstanceOf(Blob);
    });

    it('FR-011, FR-028: a viewer image is saved with whether its Annotated Image has polygons', async () => {
        const asset = 'https://images-assets.nasa.gov/image/PIA1/PIA1~medium.jpg';
        const saved = images.save('image', offlineKey.image('PIA1'), asset, true);
        (await nextRequest('/api/v1/image-assets/PIA1/PIA1~medium.jpg')).flush(jpeg());

        expect(await saved).toBe(true);
        expect((await store.read(offlineKey.image('PIA1')))?.entry).toMatchObject({ kind: 'image', hasPolygons: true });
    });

    it.each([
        ['another host', 'https://example.com/image/PIA1/PIA1~thumb.jpg'],
        ['plain http', 'http://images-assets.nasa.gov/image/PIA1/PIA1~thumb.jpg'],
        ['another path', 'https://images-assets.nasa.gov/video/PIA1/PIA1~thumb.jpg'],
        ['an extra segment', 'https://images-assets.nasa.gov/image/PIA1/x/PIA1~thumb.jpg'],
        ['a query', 'https://images-assets.nasa.gov/image/PIA1/PIA1~thumb.jpg?x=1'],
        ['not a URL', 'PIA1~thumb.jpg'],
    ])('FR-011: an asset URL on %s is not saved and nothing is downloaded', async (_case, url) => {
        expect(await images.save('thumbnail', offlineKey.thumbnail(url), url)).toBe(false);
        expect(proxied()).toEqual([]);
    });

    it.each([
        [429, 'Too Many Requests'],
        [502, 'Bad Gateway'],
        [0, 'Unknown Error'],
    ])('FR-027: an error answer (%s) means "not saved", without an error', async (status, statusText) => {
        const saved = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        const request = await nextRequest();
        if (status === 0) request.error(new ProgressEvent('error'), { status, statusText });
        else request.flush(jpeg(), { status, statusText });

        expect(await saved).toBe(false);
        expect(await store.read(offlineKey.thumbnail(ASSET))).toBeNull();
    });

    it('FR-027: each kind of failure is reported once, and a different kind later is reported too', async () => {
        for (const status of [502, 503]) {
            const failed = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
            (await nextRequest()).flush(null, { status, statusText: 'down' });
            await failed;
        }
        const notImage = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        (await nextRequest()).flush(new Blob(['<html>'], { type: 'text/html' }));
        await notImage;

        expect(logger.warn).toHaveBeenCalledTimes(2);
        expect(logger.warn).toHaveBeenLastCalledWith(expect.stringMatching(/other than an image/i), {
            type: 'text/html',
        });
    });

    it('FR-027: an answer that is not an image is not saved', async () => {
        const saved = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        (await nextRequest()).flush(new Blob(['<html>'], { type: 'text/html' }));

        expect(await saved).toBe(false);
        expect(await store.read(offlineKey.thumbnail(ASSET))).toBeNull();
    });

    it("runs at most 2 downloads at once and queues the rest, below the proxy's 4 per device (ADR-0012)", async () => {
        const assets = ['A', 'B', 'C', 'D'].map(id => `https://images-assets.nasa.gov/image/${id}/${id}~thumb.jpg`);
        const saves = assets.map(asset => images.save('thumbnail', offlineKey.thumbnail(asset), asset));

        await settle();
        const first = proxied();
        expect(first).toHaveLength(2);

        first[0]?.flush(jpeg());
        first[1]?.flush(null, { status: 502, statusText: 'Bad Gateway' });
        await settle();
        const rest = proxied();
        expect(rest.map(request => request.request.url)).toEqual([
            '/api/v1/image-assets/C/C~thumb.jpg',
            '/api/v1/image-assets/D/D~thumb.jpg',
        ]);
        rest.forEach(request => request.flush(jpeg()));

        expect(await Promise.all(saves)).toEqual([true, false, true, true]);
    });

    it('FR-027: a download that never answers gives up after the timeout and frees its slot', async () => {
        const stalled = ['A', 'B'].map(id => `https://images-assets.nasa.gov/image/${id}/${id}~thumb.jpg`);
        const stalledSaves = stalled.map(asset => images.save('thumbnail', offlineKey.thumbnail(asset), asset));
        await settle();
        const unanswered = proxied();
        expect(unanswered).toHaveLength(2);

        const queued = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        expect(await Promise.all(stalledSaves)).toEqual([false, false]);
        expect(unanswered.every(request => request.cancelled)).toBe(true);
        (await nextRequest()).flush(jpeg());

        expect(await queued).toBe(true);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/could not be downloaded/i), expect.anything());
    });

    it('FR-006, FR-011: a saved image is shown through one object URL for the session', async () => {
        const saved = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        (await nextRequest()).flush(jpeg());
        await saved;

        const [first, second] = await Promise.all([
            images.source(offlineKey.thumbnail(ASSET)),
            images.source(offlineKey.thumbnail(ASSET)),
        ]);

        expect(first).toBe('blob:saved-1');
        expect(second).toBe('blob:saved-1');
        expect(urls.createObjectURL).toHaveBeenCalledTimes(1);
    });

    it('FR-006, FR-011: an image saved again is shown from its new body, and the old object URL is revoked', async () => {
        const first = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        (await nextRequest()).flush(jpeg(10));
        await first;
        expect(await images.source(offlineKey.thumbnail(ASSET))).toBe('blob:saved-1');

        const again = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        (await nextRequest()).flush(jpeg(20));
        await again;

        await vi.waitFor(() => expect(urls.revokeObjectURL).toHaveBeenCalledWith('blob:saved-1'));
        expect(await images.source(offlineKey.thumbnail(ASSET))).toBe('blob:saved-2');
        expect(urls.createObjectURL).toHaveBeenLastCalledWith(expect.objectContaining({ size: 20 }));
    });

    it('FR-012: an image that is not saved has no source', async () => {
        expect(await images.source(offlineKey.image('nothing'))).toBeNull();
        expect(urls.createObjectURL).not.toHaveBeenCalled();
    });

    it('FR-011, FR-028: the object URL is revoked when its entry goes', async () => {
        const saved = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        (await nextRequest()).flush(jpeg());
        await saved;
        await images.source(offlineKey.thumbnail(ASSET));

        await store.remove([offlineKey.thumbnail(ASSET)]);

        await vi.waitFor(() => expect(urls.revokeObjectURL).toHaveBeenCalledWith('blob:saved-1'));
        expect(await images.source(offlineKey.thumbnail(ASSET))).toBeNull();
    });

    it('FR-025: clearing the saved content revokes every object URL', async () => {
        const saved = images.save('thumbnail', offlineKey.thumbnail(ASSET), ASSET);
        (await nextRequest()).flush(jpeg());
        await saved;
        await images.source(offlineKey.thumbnail(ASSET));

        await store.clear();

        await vi.waitFor(() => expect(urls.revokeObjectURL).toHaveBeenCalledWith('blob:saved-1'));
    });
});
