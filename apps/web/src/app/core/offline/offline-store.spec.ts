import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { DEFAULT_OFFLINE_CONFIG, OFFLINE_CONFIG } from '../config/offline-config.token';
import { AppLogger } from '../logging/app-logger';

import { idbRequest, OfflineDb } from './offline-db';
import { OfflineStore } from './offline-store';
import { OfflinePutResult, offlineKey } from './offline.models';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 6, 12, 0, 0);

describe('OfflineStore', () => {
    let store: OfflineStore;
    let removed: string[];
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    function configure(options: { limitBytes?: number; view?: unknown } = {}): void {
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: options.view ?? { indexedDB: new IDBFactory() } } },
                { provide: AppLogger, useValue: logger },
                {
                    provide: OFFLINE_CONFIG,
                    useValue: {
                        ...DEFAULT_OFFLINE_CONFIG,
                        limitBytes: options.limitBytes ?? DEFAULT_OFFLINE_CONFIG.limitBytes,
                    },
                },
            ],
        });
        store = TestBed.inject(OfflineStore);
        removed = [];
        store.removed.subscribe(keys => removed.push(...keys));
    }

    /** Moves the clock, so each save or read is used later than the one before. */
    function at(time: number): void {
        vi.setSystemTime(time);
    }

    function blob(bytes: number): Blob {
        return new Blob(['x'.repeat(bytes)], { type: 'image/jpeg' });
    }

    function putResults(
        phrase: string,
        thumbnails: readonly string[],
        payload = '{}',
        savedAt = Date.now(),
    ): Promise<OfflinePutResult> {
        return store.put({ kind: 'results', key: offlineKey.results(phrase), savedAt, thumbnails }, payload);
    }

    function putThumbnail(url: string, bytes: number): Promise<OfflinePutResult> {
        return store.put({ kind: 'thumbnail', key: offlineKey.thumbnail(url), savedAt: Date.now(), url }, blob(bytes));
    }

    function putImage(id: string, bytes: number, hasPolygons = false): Promise<OfflinePutResult> {
        const url = `https://images-assets.nasa.gov/image/${id}/${id}~medium.jpg`;
        return store.put(
            { kind: 'image', key: offlineKey.image(id), savedAt: Date.now(), url, hasPolygons },
            blob(bytes),
        );
    }

    async function savedKeys(): Promise<string[]> {
        const keys = await TestBed.inject(OfflineDb).transact(
            ['entries'],
            'readonly',
            tx => idbRequest(tx.objectStore('entries').getAllKeys()),
            [],
        );
        return keys.map(String).sort();
    }

    beforeEach(() => at(T0));
    afterEach(() => vi.useRealTimers());

    it('FR-007, FR-011: a saved result batch and a saved image read back whole, with their byte counts', async () => {
        configure();
        const batch = JSON.stringify({ phrase: 'mars', total: 1, results: [] });

        expect(await putResults('mars', [], batch, T0 - 1000)).toBe('saved');
        expect(await putImage('a', 120)).toBe('saved');

        const results = await store.read(offlineKey.results('mars'));
        expect(results?.payload).toBe(batch);
        expect(results?.entry).toMatchObject({ kind: 'results', savedAt: T0 - 1000, bytes: batch.length });
        const image = await store.read(offlineKey.image('a'));
        expect(image?.payload).toBeInstanceOf(Blob);
        expect(image?.entry).toMatchObject({ kind: 'image', bytes: 120, hasPolygons: false });
    });

    it('FR-026: results are counted in UTF-8 bytes, not characters', async () => {
        configure();
        await putResults('mars', [], '"Ångström"');
        expect((await store.read(offlineKey.results('mars')))?.entry.bytes).toBe(12);
    });

    it('FR-007: nothing saved under a key reads as nothing', async () => {
        configure();
        expect(await store.read(offlineKey.results('venus'))).toBeNull();
    });

    it('FR-026: a save that would pass the limit removes the least recently used content first', async () => {
        configure({ limitBytes: 300 });
        await putImage('a', 100);
        at(T0 + 1);
        await putImage('b', 100);
        at(T0 + 2);
        await putImage('c', 100);

        at(T0 + 3);
        expect(await putImage('d', 150)).toBe('saved');

        expect(await savedKeys()).toEqual(['image:c', 'image:d']);
        expect(removed).toEqual(['image:a', 'image:b']);
    });

    it('FR-026: reading an item counts as using it, so it outlives an older unread one', async () => {
        configure({ limitBytes: 200 });
        await putImage('a', 100);
        at(T0 + 1);
        await putImage('b', 100);
        at(T0 + 2);
        await store.read(offlineKey.image('a'));

        at(T0 + 3);
        await putImage('c', 100);

        expect(await savedKeys()).toEqual(['image:a', 'image:c']);
    });

    it('FR-028: images with polygons go last, after results, thumbnails and images without polygons used later', async () => {
        configure({ limitBytes: 300 });
        await putImage('annotated', 100, true);
        at(T0 + 1);
        await putResults('mars', [], 'x'.repeat(100));
        at(T0 + 2);
        await putImage('plain', 100);

        at(T0 + 3);
        await putImage('new', 200);

        expect(await savedKeys()).toEqual(['image:annotated', 'image:new']);
    });

    it('FR-028: when nothing else is left, images with polygons go too, least recently used first', async () => {
        configure({ limitBytes: 200 });
        await putImage('a', 100, true);
        at(T0 + 1);
        await putImage('b', 100, true);

        at(T0 + 2);
        await putImage('c', 100);

        expect(await savedKeys()).toEqual(['image:b', 'image:c']);
    });

    it('FR-026: an item larger than the whole limit is not saved, says so, and nothing is removed for it', async () => {
        configure({ limitBytes: 200 });
        await putImage('a', 100);

        expect(await putImage('huge', 201)).toBe('too-large');
        expect(await putImage('huger', 202)).toBe('too-large');

        expect(await savedKeys()).toEqual(['image:a']);
        expect(removed).toEqual([]);
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/larger than the whole limit/i), {
            key: 'image:huge',
            bytes: 201,
            limitBytes: 200,
        });
    });

    it('FR-026: saving an item again replaces it and counts its bytes once', async () => {
        configure({ limitBytes: 200 });
        await putImage('a', 100);
        at(T0 + 1);
        await putImage('b', 100);

        at(T0 + 2);
        expect(await putImage('b', 100)).toBe('saved');

        expect(await savedKeys()).toEqual(['image:a', 'image:b']);
    });

    it('FR-011: saving an item again announces that its old body is gone', async () => {
        configure();
        await putImage('a', 10);

        await putImage('a', 20);

        expect(removed).toEqual(['image:a']);
        expect((await store.read(offlineKey.image('a')))?.entry.bytes).toBe(20);
    });

    it('FR-011, FR-028: a removed result batch takes the thumbnails no other saved batch lists', async () => {
        configure({ limitBytes: 400 });
        await putResults('mars', ['t1', 't2'], 'x'.repeat(100));
        at(T0 + 1);
        await putResults('moon', ['t2'], 'x'.repeat(100));
        at(T0 + 2);
        await putThumbnail('t1', 50);
        await putThumbnail('t2', 50);

        at(T0 + 3);
        await putImage('new', 150);

        expect(await savedKeys()).toEqual(['image:new', 'results:moon', 'thumbnail:t2']);
        expect(removed).toEqual(['results:mars', 'thumbnail:t1']);
    });

    it("FR-011: a batch saved again without a row takes that row's thumbnail", async () => {
        configure();
        await putResults('mars', ['t1', 't2']);
        await putThumbnail('t1', 10);
        await putThumbnail('t2', 10);

        await putResults('mars', ['t2']);

        expect(await savedKeys()).toEqual(['results:mars', 'thumbnail:t2']);
    });

    it('FR-008, FR-011: keeping the phrases of the history removes every other batch and its thumbnails', async () => {
        configure();
        await putResults('mars', ['t1']);
        await putResults('moon', ['t2']);
        await putThumbnail('t1', 10);
        await putThumbnail('t2', 10);
        await putImage('a', 10);

        expect(await store.keepResults(['moon'])).toBe(true);

        expect(await savedKeys()).toEqual(['image:a', 'results:moon', 'thumbnail:t2']);
        expect(removed).toEqual(['results:mars', 'thumbnail:t1']);
    });

    it('FR-008: a batch fetched more than 7 days ago is removed even for a phrase still in the history', async () => {
        configure();
        await putResults('old', [], '{}', T0 - 7 * DAY - 1);
        await putResults('recent', [], '{}', T0 - 7 * DAY);

        await store.keepResults(['old', 'recent']);

        expect(await savedKeys()).toEqual(['results:recent']);
    });

    it('FR-028: marking images with polygons follows the annotations, so the marked ones go last', async () => {
        configure({ limitBytes: 300 });
        await putImage('a', 100, true);
        at(T0 + 1);
        await putImage('b', 100);
        at(T0 + 2);
        await putImage('c', 100);

        expect(await store.setPolygons(['b'])).toBe(true);
        at(T0 + 3);
        await putImage('d', 150);

        expect(await savedKeys()).toEqual(['image:b', 'image:d']);
    });

    it('annotated-images FR-019: the ids of the saved images, and only of images', async () => {
        configure();
        await putImage('a', 10, true);
        await putImage('b', 10);
        await putThumbnail('https://images-assets.nasa.gov/image/c/c~thumb.jpg', 10);
        await putResults('moon', []);

        expect([...(await store.savedImageIds())].sort()).toEqual(['a', 'b']);
    });

    it('QA 2026-12-07 BUG 1: the saved thumbnails by the image they show, read off their asset URLs', async () => {
        configure();
        const thumb = (id: string): string => `https://images-assets.nasa.gov/image/${id}/${id}~thumb.jpg`;
        await putResults('moon', [thumb('a'), thumb('b')]);
        await putThumbnail(thumb('a'), 10);
        await putThumbnail(thumb('b'), 10);
        await putImage('c', 10);

        expect(await store.savedThumbnailUrls()).toEqual({ a: thumb('a'), b: thumb('b') });
    });

    it('FR-011: removing a batch by key takes its thumbnails no other batch lists', async () => {
        configure();
        await putResults('mars', ['t1']);
        await putThumbnail('t1', 10);

        expect(await store.remove([offlineKey.results('mars')])).toBe(true);

        expect(await savedKeys()).toEqual([]);
        expect(removed).toEqual(['results:mars', 'thumbnail:t1']);
    });

    it('FR-025: clearing removes every saved result and image', async () => {
        configure();
        await putResults('mars', ['t1']);
        await putThumbnail('t1', 10);
        await putImage('a', 10, true);

        expect(await store.clear()).toBe(true);

        expect(await savedKeys()).toEqual([]);
        expect([...removed].sort()).toEqual(['image:a', 'results:mars', 'thumbnail:t1']);
        expect(await store.read(offlineKey.image('a'))).toBeNull();
    });

    it('FR-017: a row of another shape is removed, never returned', async () => {
        configure();
        await TestBed.inject(OfflineDb).transact(
            ['entries', 'payloads'],
            'readwrite',
            async tx => {
                await idbRequest(tx.objectStore('entries').put({ key: 'image:x', kind: 'picture' }));
                await idbRequest(tx.objectStore('payloads').put('body', 'image:x'));
            },
            undefined,
        );

        expect(await store.read('image:x')).toBeNull();
        expect(await savedKeys()).toEqual([]);
    });

    it('FR-017: an entry whose body is missing or of the wrong kind is removed, never returned', async () => {
        configure();
        await putImage('a', 10);
        await TestBed.inject(OfflineDb).transact(
            ['payloads'],
            'readwrite',
            tx => idbRequest(tx.objectStore('payloads').put('not a blob', 'image:a')),
            undefined,
        );

        expect(await store.read(offlineKey.image('a'))).toBeNull();
        expect(await savedKeys()).toEqual([]);
        expect(removed).toEqual(['image:a']);
    });

    it('FR-027: without IndexedDB nothing is saved ("unavailable"), nothing reads back, and nothing throws', async () => {
        configure({ view: {} });

        expect(await putImage('a', 10)).toBe('unavailable');
        expect(await store.read(offlineKey.image('a'))).toBeNull();
        expect(await store.remove(['image:a'])).toBe(false);
        expect(await store.keepResults([])).toBe(false);
        expect(await store.setPolygons([])).toBe(false);
        expect(await store.clear()).toBe(false);
        expect(await store.savedImageIds()).toEqual([]);
        expect(await store.savedThumbnailUrls()).toEqual({});
        expect(removed).toEqual([]);
    });
});
