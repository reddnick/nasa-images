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

    it('FR-025 (review): a session-storage change under the same key is not a change of the saved history', () => {
        const storage = configure(window);
        const changed = vi.fn();
        const subscription = storage.changes('k').subscribe(changed);
        window.dispatchEvent(new StorageEvent('storage', { key: 'k', storageArea: sessionStorage }));
        expect(changed).not.toHaveBeenCalled();
        subscription.unsubscribe();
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

    it('FR-022 (review): a read or a removal the storage refuses reads as absent and is reported once', () => {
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
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });
});
