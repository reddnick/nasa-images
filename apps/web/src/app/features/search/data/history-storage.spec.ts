import { TestBed } from '@angular/core/testing';

import { HISTORY_CONFIG } from '../../../core/config/history-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage } from '../../../core/storage/browser-storage';

import { HistoryStorage } from './history-storage';
import { RememberedQuery } from './history.models';

const KEY = 'test.history.v1';

const entry = (phrase: string, overrides: Partial<RememberedQuery> = {}): RememberedQuery => ({
    phrase,
    words: phrase.split(' '),
    firstUsedAt: 1_700_000_000_000,
    lastUsedAt: 1_700_000_001_000,
    useCount: 1,
    openCount: 0,
    lastMatchCount: 42,
    ...overrides,
});

describe('HistoryStorage', () => {
    let storage: HistoryStorage;
    let raw: Map<string, string>;
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        raw = new Map();
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: BrowserStorage,
                    useValue: {
                        get: (k: string) => raw.get(k) ?? null,
                        set: (k: string, v: string) => raw.set(k, v) && true,
                        remove: (k: string) => raw.delete(k),
                        isAvailable: true,
                    },
                },
                {
                    provide: HISTORY_CONFIG,
                    useValue: {
                        maxEntries: 100,
                        maxSuggestions: 8,
                        prefixWindowMs: 10_000,
                        persistDebounceMs: 250,
                        storageKey: KEY,
                    },
                },
                { provide: AppLogger, useValue: logger },
            ],
        });
        storage = TestBed.inject(HistoryStorage);
    });

    it('FR-021: what is saved is loaded back, in the same order', () => {
        storage.save([entry('moon landing', { useCount: 3 }), entry('mars rover')]);
        const loaded = storage.load();
        expect(loaded.map(e => e.phrase)).toEqual(['moon landing', 'mars rover']);
        expect(loaded[0]).toMatchObject({ useCount: 3, lastMatchCount: 42 });
    });

    it('sync FR-017: a document kept aside reads by the same rules as the stored one', () => {
        storage.save([entry('moon landing', { useCount: 3 })]);
        const document = raw.get(KEY) ?? null;
        raw.clear();
        expect(storage.read(document)).toEqual([entry('moon landing', { useCount: 3 })]);
        expect(storage.read(null)).toEqual([]);
    });

    it('FR-021: words are recomputed on load, never trusted from storage', () => {
        raw.set(KEY, JSON.stringify({ version: 1, entries: [{ ...entry('moon landing'), words: ['tampered'] }] }));
        expect(storage.load()[0]?.words).toEqual(['moon', 'landing']);
    });

    it('FR-022: nothing stored means an empty history', () => {
        expect(storage.load()).toEqual([]);
        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('FR-022: corrupted JSON is discarded silently for the user and warned about once', () => {
        raw.set(KEY, '{not json');
        expect(storage.load()).toEqual([]);
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-022: an invalid entry is dropped on its own; the rest survive', () => {
        raw.set(
            KEY,
            JSON.stringify({
                version: 1,
                entries: [entry('moon'), { phrase: 'x' }, { phrase: 'ok phrase', useCount: 0 }, 42, entry('mars')],
            }),
        );
        expect(storage.load().map(e => e.phrase)).toEqual(['moon', 'mars']);
    });

    it('FR-022: an unknown version is treated as no history', () => {
        raw.set(KEY, JSON.stringify({ version: 2, entries: [entry('moon')] }));
        expect(storage.load()).toEqual([]);
    });

    it('FR-021: the persisted shape is versioned and carries no derived words', () => {
        expect(storage.save([entry('moon landing')])).toBe(true);
        const persisted = JSON.parse(raw.get(KEY) ?? '{}') as { version: number; entries: Record<string, unknown>[] };
        expect(persisted.version).toBe(1);
        expect(persisted.entries[0]).not.toHaveProperty('words');
    });

    it('FR-022 (review): a write that only reached memory is reported to the caller', () => {
        vi.spyOn(TestBed.inject(BrowserStorage), 'set').mockReturnValue(false);
        expect(storage.save([entry('moon')])).toBe(false);
    });

    it('FR-021 (review): saving never throws — a failing write is warned about and reported as not persisted', () => {
        vi.spyOn(TestBed.inject(BrowserStorage), 'set').mockImplementation(() => {
            throw new Error('boom');
        });
        expect(() => storage.save([entry('moon')])).not.toThrow();
        expect(storage.save([entry('moon')])).toBe(false);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/not (be )?saved|save/i), expect.anything());
    });

    it('FR-004, FR-022 (changed 2026-12-03): a remembered phrase with fewer than two letters or digits is dropped on load', () => {
        raw.set(KEY, JSON.stringify({ version: 1, entries: [entry('a!'), entry('3d')] }));
        expect(storage.load().map(remembered => remembered.phrase)).toEqual(['3d']);
    });

    it('FR-022 (changed 2026-12-03): readable phrases are normalised on load, equal ones merged, too short ones dropped', () => {
        const stored = [
            entry('moon', { firstUsedAt: 1_000, lastUsedAt: 5_000, useCount: 1, openCount: 0, lastMatchCount: 10 }),
            entry('  MOON  ', { firstUsedAt: 500, lastUsedAt: 9_000, useCount: 2, openCount: 1, lastMatchCount: 12 }),
            entry('moon', { firstUsedAt: 2_000, lastUsedAt: 3_000, useCount: 3, openCount: 0, lastMatchCount: 7 }),
            entry('Mars   Rover', { lastUsedAt: 4_000 }),
            entry(' x ', { lastUsedAt: 8_000 }),
            entry('!!', { lastUsedAt: 8_000 }),
        ];
        raw.set(KEY, JSON.stringify({ version: 1, entries: stored }));
        expect(storage.load()).toEqual([
            entry('moon', {
                words: ['moon'],
                firstUsedAt: 500,
                lastUsedAt: 9_000,
                useCount: 6,
                openCount: 1,
                lastMatchCount: 12,
            }),
            entry('mars rover', { words: ['mars', 'rover'], lastUsedAt: 4_000 }),
        ]);
    });

    it('FR-022 (review): unknown fields of a stored entry are dropped, not carried along', () => {
        raw.set(
            KEY,
            JSON.stringify({ version: 1, entries: [{ ...entry('moon'), words: ['x'], junk: 1, __proto__: { a: 1 } }] }),
        );
        const [loaded] = storage.load();
        expect(loaded).toEqual(entry('moon', { words: ['moon'] }));
        expect(loaded).not.toHaveProperty('junk');
    });

    it('FR-022 (review): hydration keeps at most the configured number of entries, the most recently used ones', () => {
        const entries = Array.from({ length: 103 }, (_, i) =>
            entry(`phrase ${i}`, { lastUsedAt: 1_700_000_000_000 + i }),
        );
        raw.set(KEY, JSON.stringify({ version: 1, entries }));
        const loaded = storage.load();
        expect(loaded).toHaveLength(100);
        expect(loaded.map(e => e.phrase)).not.toContain('phrase 0');
        expect(loaded.map(e => e.phrase)).toContain('phrase 102');
    });
});
