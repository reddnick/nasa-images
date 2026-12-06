import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../../../core/logging/app-logger';
import { OfflineStore } from '../../../core/offline/offline-store';
import { offlineKey } from '../../../core/offline/offline.models';

import { SavedResults } from './saved-results';
import { SearchBatch, SearchResult } from './search.models';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);

function result(
    id: string,
    thumbnailUrl: string | null = `https://images-assets.nasa.gov/image/${id}/${id}~thumb.jpg`,
): SearchResult {
    return {
        id,
        title: `Title ${id}`,
        dateCreated: '2020-01-01T00:00:00Z',
        center: null,
        thumbnailUrl,
        image: {
            url: `https://images-assets.nasa.gov/image/${id}/${id}~medium.jpg`,
            width: 640,
            height: 480,
            aspect: 4 / 3,
        },
    };
}

function batch(phrase: string, page = 1): SearchBatch {
    return { phrase, page, total: 120, results: [result('a'), result('b', null)] };
}

describe('SavedResults', () => {
    let saved: SavedResults;
    let store: OfflineStore;
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        vi.setSystemTime(NOW);
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: { indexedDB: new IDBFactory() } } },
                { provide: AppLogger, useValue: logger },
            ],
        });
        saved = TestBed.inject(SavedResults);
        store = TestBed.inject(OfflineStore);
    });

    afterEach(() => vi.useRealTimers());

    it('FR-007: a first batch saved with its fetch time reads back whole, with that time', async () => {
        expect(await saved.save(batch('mars'), NOW - 1000)).toBe(true);

        expect(await saved.read('mars')).toEqual({ batch: batch('mars'), savedAt: NOW - 1000 });
    });

    it('FR-011: the saved batch lists the thumbnails of its rows, so they stay while it does', async () => {
        await saved.save(batch('mars'), NOW);

        const record = await store.read(offlineKey.results('mars'));
        expect(record?.entry).toMatchObject({ thumbnails: ['https://images-assets.nasa.gov/image/a/a~thumb.jpg'] });
    });

    it('FR-008: only the first batch of a phrase is saved', async () => {
        expect(await saved.save(batch('mars', 2), NOW)).toBe(false);
        expect(await saved.read('mars')).toBeNull();
    });

    it('FR-007: a phrase never saved reads as nothing', async () => {
        expect(await saved.read('venus')).toBeNull();
    });

    it('FR-008: saved results older than 7 days are not shown and are removed', async () => {
        await saved.save(batch('old'), NOW - 7 * DAY - 1);
        await saved.save(batch('recent'), NOW - 7 * DAY);

        expect(await saved.read('old')).toBeNull();
        expect(await store.read(offlineKey.results('old'))).toBeNull();
        expect(await saved.read('recent')).not.toBeNull();
    });

    it('FR-017: unreadable saved results are removed, never shown, and the drop is logged', async () => {
        await store.put(
            { kind: 'results', key: offlineKey.results('mars'), savedAt: NOW, thumbnails: [] },
            '{"phrase":1}',
        );
        await store.put({ kind: 'results', key: offlineKey.results('moon'), savedAt: NOW, thumbnails: [] }, 'not json');

        expect(await saved.read('mars')).toBeNull();
        expect(await saved.read('moon')).toBeNull();
        expect(await store.read(offlineKey.results('mars'))).toBeNull();
        expect(await store.read(offlineKey.results('moon'))).toBeNull();
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/saved results/i), expect.anything());
    });

    it("FR-008: keeping the history's phrases removes the saved results of every other phrase", async () => {
        await saved.save(batch('mars'), NOW);
        await saved.save(batch('moon'), NOW);

        await saved.keepOnly(['moon']);

        expect(await saved.read('mars')).toBeNull();
        expect(await saved.read('moon')).not.toBeNull();
    });
});
