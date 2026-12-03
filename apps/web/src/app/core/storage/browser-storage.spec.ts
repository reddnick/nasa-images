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
});
