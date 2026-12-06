import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../logging/app-logger';

import { BrowserStorage } from './browser-storage';

describe('BrowserStorage', () => {
    afterEach(() => localStorage.clear());

    function configure(view: unknown): BrowserStorage {
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: view } },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
        });
        return TestBed.inject(BrowserStorage);
    }

    function configureAgain(view: unknown): BrowserStorage {
        TestBed.resetTestingModule();
        return configure(view);
    }

    it('FR-021: round-trips a value through the browser profile storage', () => {
        const storage = configure(window);
        expect(storage.isAvailable).toBe(true);
        storage.set('k', 'v');
        expect(storage.get('k')).toBe('v');
        expect(localStorage.getItem('k')).toBe('v');
        storage.remove('k');
        expect(storage.get('k')).toBeNull();
    });

    it('FR-022: when the storage cannot even be reached, the app keeps working in memory', () => {
        const storage = configure({
            get localStorage(): Storage {
                throw new Error('SecurityError');
            },
        });
        expect(storage.isAvailable).toBe(false);
        expect(storage.set('k', 'v')).toBe(false);
        expect(storage.get('k')).toBe('v');
        storage.remove('k');
        expect(storage.get('k')).toBeNull();
    });

    it('FR-022: a write that the storage refuses (quota) is kept in memory for the session and warned once', () => {
        const refusing = {
            getItem: (): null => null,
            setItem: (): void => {
                throw new Error('QuotaExceededError');
            },
            removeItem: (): void => undefined,
        };
        const storage = configure({ localStorage: refusing });
        const logger = TestBed.inject(AppLogger);
        expect(storage.set('k', 'v')).toBe(false);
        expect(storage.set('k2', 'v2')).toBe(false);
        expect(storage.get('k')).toBe('v');
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-022: without a window at all (no browser), everything is in memory and nothing throws', () => {
        const storage = configure(null);
        expect(storage.isAvailable).toBe(false);
        storage.set('k', 'v');
        expect(storage.get('k')).toBe('v');
    });

    it('FR-025 (added 2026-12-03): reports a change another tab made to the key, or a clear of the whole storage', () => {
        const storage = configure(window);
        const changed = vi.fn();
        const subscription = storage.changes('k').subscribe(changed);
        window.dispatchEvent(new StorageEvent('storage', { key: 'k', storageArea: localStorage }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'other', storageArea: localStorage }));
        window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }));
        expect(changed).toHaveBeenCalledTimes(2);
        subscription.unsubscribe();
    });

    it('sync QA 2026-12-05 BUG 2: tells a removal of the key, or a clear of the whole storage, from a write', () => {
        const storage = configure(window);
        const kinds: string[] = [];
        const subscription = storage.changes('k').subscribe(kind => kinds.push(kind));
        window.dispatchEvent(new StorageEvent('storage', { key: 'k', newValue: 'v', storageArea: localStorage }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'k', newValue: null, storageArea: localStorage }));
        window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }));
        expect(kinds).toEqual(['written', 'removed', 'removed']);
        subscription.unsubscribe();
    });

    it('FR-025 (review): a session-storage change under the same key is not a change of the saved history', () => {
        const storage = configure(window);
        const changed = vi.fn();
        const subscription = storage.changes('k').subscribe(changed);
        window.dispatchEvent(new StorageEvent('storage', { key: 'k', storageArea: sessionStorage }));
        expect(changed).not.toHaveBeenCalled();
        subscription.unsubscribe();
    });

    it('sync FR-019: reports a change another tab made to any key under a prefix, or a clear of the whole storage', () => {
        const storage = configure(window);
        const changed = vi.fn();
        const subscription = storage.changesUnder('sync.outbox.').subscribe(changed);
        window.dispatchEvent(new StorageEvent('storage', { key: 'sync.outbox.a', storageArea: localStorage }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'sync.meta', storageArea: localStorage }));
        window.dispatchEvent(new StorageEvent('storage', { key: 'sync.outbox.b', storageArea: sessionStorage }));
        window.dispatchEvent(new StorageEvent('storage', { key: null, storageArea: localStorage }));
        expect(changed).toHaveBeenCalledTimes(2);
        subscription.unsubscribe();
        expect(() => configureAgain(null).changesUnder('x').subscribe().unsubscribe()).not.toThrow();
    });

    it('FR-025: without a window there are no other tabs, and nothing throws', () => {
        const storage = configure(null);
        const changed = vi.fn();
        expect(() => storage.changes('k').subscribe(changed).unsubscribe()).not.toThrow();
        expect(changed).not.toHaveBeenCalled();
    });

    it('FR-022 (review): a storage that cannot be reached is reported once, at start, not silently', () => {
        configure({
            get localStorage(): Storage {
                throw new Error('SecurityError');
            },
        });
        const logger = TestBed.inject(AppLogger);
        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/storage/i), expect.anything());
    });

    it('FR-022 (review): a read or a removal the storage refuses reads as absent, each kind reported once', () => {
        const broken = {
            getItem: (): string => {
                throw new Error('InvalidStateError');
            },
            setItem: (): void => undefined,
            removeItem: (): void => {
                throw new Error('InvalidStateError');
            },
        };
        const storage = configure({ localStorage: broken });
        const logger = TestBed.inject(AppLogger);
        expect(storage.get('k')).toBeNull();
        storage.remove('k');
        expect(storage.get('k2')).toBeNull();
        storage.remove('k2');
        expect(logger.warn).toHaveBeenCalledTimes(2);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/read/), expect.anything());
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/removal/), expect.anything());
    });

    it('sync FR-005, FR-017: a write that must land whole either reaches the profile or changes nothing, not even in memory', () => {
        const saved = new Map<string, string>([['k', 'old']]);
        const refusingLarge = {
            getItem: (key: string): string | null => saved.get(key) ?? null,
            setItem: (key: string, value: string): void => {
                if (value.length > 3) throw new Error('QuotaExceededError');
                saved.set(key, value);
            },
            removeItem: (key: string): void => void saved.delete(key),
        };
        const storage = configure({ localStorage: refusingLarge });
        expect(storage.trySet('k', 'too large')).toBe(false);
        expect(storage.get('k')).toBe('old');
        expect(storage.trySet('k', 'new')).toBe(true);
        expect(saved.get('k')).toBe('new');
        expect(TestBed.inject(AppLogger).warn).toHaveBeenCalledTimes(1);

        const inMemory = configureAgain(null);
        expect(inMemory.trySet('k', 'too large')).toBe(true);
        expect(inMemory.get('k')).toBe('too large');
    });

    it('sync FR-015, FR-019: lists the keys under a prefix — saved ones and those kept in memory — once each, sorted', () => {
        const refusingLarge = {
            store: new Map<string, string>([
                ['outbox.b', '1'],
                ['outbox.a', '1'],
                ['other', '1'],
            ]),
            get length(): number {
                return this.store.size;
            },
            key(index: number): string | null {
                return [...this.store.keys()][index] ?? null;
            },
            getItem(key: string): string | null {
                return this.store.get(key) ?? null;
            },
            setItem(key: string, value: string): void {
                if (value.length > 3) throw new Error('QuotaExceededError');
                this.store.set(key, value);
            },
            removeItem(key: string): void {
                this.store.delete(key);
            },
        };
        const storage = configure({ localStorage: refusingLarge });
        storage.set('outbox.c', 'too large');
        storage.set('outbox.a', 'too large');
        expect(storage.keys('outbox.')).toEqual(['outbox.a', 'outbox.b', 'outbox.c']);
    });

    it('sync FR-015: without any storage the keys come from memory, and a storage that refuses to list is reported once', () => {
        const inMemory = configure(null);
        inMemory.set('outbox.a', 'v');
        expect(inMemory.keys('outbox.')).toEqual(['outbox.a']);

        TestBed.resetTestingModule();
        const refusing = configure({
            localStorage: {
                get length(): number {
                    throw new Error('InvalidStateError');
                },
                getItem: (): null => null,
                setItem: (): void => undefined,
                removeItem: (): void => undefined,
            },
        });
        const logger = TestBed.inject(AppLogger);
        expect(refusing.keys('outbox.')).toEqual([]);
        expect(refusing.keys('outbox.')).toEqual([]);
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    describe('freeze (PWA FR-016: a tab that heard of a newer build)', () => {
        it('PWA FR-016: a write after the freeze stays in this tab and never overwrites what the newer build stored', () => {
            const storage = configure(window);
            storage.freeze();
            localStorage.setItem('k', 'newer');

            expect(storage.set('k', 'older')).toBe(false);

            expect(localStorage.getItem('k')).toBe('newer');
            expect(storage.get('k')).toBe('older');
        });

        it('PWA FR-016: a write that must land whole changes nothing after the freeze, not even in memory', () => {
            const storage = configure(window);
            localStorage.setItem('k', 'newer');
            storage.freeze();

            expect(storage.trySet('k', 'older')).toBe(false);

            expect(localStorage.getItem('k')).toBe('newer');
            expect(storage.get('k')).toBe('newer');
        });

        it('PWA FR-016: a removal after the freeze hides the key in this tab only', () => {
            const storage = configure(window);
            localStorage.setItem('p.a', 'kept');
            localStorage.setItem('p.b', 'kept');
            storage.freeze();

            storage.remove('p.a');

            expect(localStorage.getItem('p.a')).toBe('kept');
            expect(storage.get('p.a')).toBeNull();
            expect(storage.keys('p.')).toEqual(['p.b']);
            storage.set('p.a', 'again');
            expect(storage.keys('p.')).toEqual(['p.a', 'p.b']);
        });

        it('PWA FR-016: what another tab writes after the freeze is still read', () => {
            const storage = configure(window);
            storage.freeze();
            localStorage.setItem('k', 'newer');
            expect(storage.get('k')).toBe('newer');
        });

        it('QA 2026-12-06 BUG 2: after the freeze, a key no other tab has written since this tab last knew it is still written', () => {
            localStorage.setItem('k', 'read');
            const storage = configure(window);
            expect(storage.get('k')).toBe('read');
            storage.freeze();

            expect(storage.set('k', 'polygon')).toBe(true);
            expect(localStorage.getItem('k')).toBe('polygon');
            // Its own write is what it knows now: the next write goes too.
            expect(storage.set('k', 'polygon 2')).toBe(true);
            expect(localStorage.getItem('k')).toBe('polygon 2');
        });

        it('QA 2026-12-06 BUG 2: a key the newer build wrote after this tab last knew it is never overwritten, even once read', () => {
            localStorage.setItem('k', 'read');
            const storage = configure(window);
            storage.get('k');
            storage.freeze();
            localStorage.setItem('k', 'newer');
            expect(storage.get('k')).toBe('newer');

            expect(storage.set('k', 'older')).toBe(false);
            expect(localStorage.getItem('k')).toBe('newer');
            expect(storage.get('k')).toBe('older');
        });

        it('QA 2026-12-06 BUG 2: a new key nobody holds (a queued change) is written after the freeze; one another tab created is not', () => {
            const storage = configure(window);
            storage.freeze();
            expect(storage.trySet('outbox.1', 'change')).toBe(true);
            expect(localStorage.getItem('outbox.1')).toBe('change');

            localStorage.setItem('outbox.2', 'theirs');
            expect(storage.trySet('outbox.2', 'mine')).toBe(false);
            expect(localStorage.getItem('outbox.2')).toBe('theirs');
        });

        it('QA 2026-12-06 BUG 2: a removal after the freeze reaches the profile only when nobody wrote the key since', () => {
            localStorage.setItem('mine', 'a');
            localStorage.setItem('theirs', 'a');
            const storage = configure(window);
            storage.get('mine');
            storage.get('theirs');
            storage.freeze();
            localStorage.setItem('theirs', 'newer');

            storage.remove('mine');
            storage.remove('theirs');

            expect(localStorage.getItem('mine')).toBeNull();
            expect(localStorage.getItem('theirs')).toBe('newer');
            expect(storage.get('theirs')).toBeNull();
        });

        it('PWA FR-016: the freeze is reported once, not silently', () => {
            const storage = configure(window);
            storage.freeze();
            storage.freeze();
            const logger = TestBed.inject(AppLogger);
            expect(logger.warn).toHaveBeenCalledTimes(1);
            expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/newer build/i));
        });
    });
});
