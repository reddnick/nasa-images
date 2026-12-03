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
        storage.save([entry('moon landing')]);
        const persisted = JSON.parse(raw.get(KEY) ?? '{}') as { version: number; entries: Record<string, unknown>[] };
        expect(persisted.version).toBe(1);
        expect(persisted.entries[0]).not.toHaveProperty('words');
    });
});
