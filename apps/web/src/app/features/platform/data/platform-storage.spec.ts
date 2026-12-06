import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../../../core/logging/app-logger';

import { DISMISSED_VERSION_KEY, PlatformStorage } from './platform-storage';

describe('PlatformStorage', () => {
    afterEach(() => localStorage.clear());

    function configure(): PlatformStorage {
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: window } },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
        });
        return TestBed.inject(PlatformStorage);
    }

    it("FR-014: remembers the version whose notice was dismissed, under the plan's key", () => {
        const storage = configure();
        expect(storage.dismissedVersion()).toBeNull();
        storage.dismiss('abc');
        expect(storage.dismissedVersion()).toBe('abc');
        expect(localStorage.getItem(DISMISSED_VERSION_KEY)).toBe('abc');
        expect(DISMISSED_VERSION_KEY).toBe('nasa-search.app.dismissed-version');
    });

    it('FR-014: a dismissal in another tab is heard with its version', () => {
        const storage = configure();
        const heard: string[] = [];
        storage.dismissedElsewhere$.subscribe(version => heard.push(version));
        localStorage.setItem(DISMISSED_VERSION_KEY, 'xyz');
        window.dispatchEvent(
            new StorageEvent('storage', { key: DISMISSED_VERSION_KEY, newValue: 'xyz', storageArea: localStorage }),
        );
        expect(heard).toEqual(['xyz']);
    });
});
