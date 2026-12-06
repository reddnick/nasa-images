import { TestBed } from '@angular/core/testing';
import { SwUpdate, VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';

import { AppLogger } from '../../../core/logging/app-logger';

import { AppUpdates } from './app-updates';

describe('AppUpdates', () => {
    let versionUpdates: Subject<VersionEvent>;
    let unrecoverable: Subject<{ type: 'UNRECOVERABLE_STATE'; reason: string }>;
    let checkForUpdate: ReturnType<typeof vi.fn<() => Promise<boolean>>>;
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    function configure(sw: Partial<SwUpdate> | null): AppUpdates {
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                ...(sw === null ? [] : [{ provide: SwUpdate, useValue: sw }]),
                { provide: AppLogger, useValue: logger },
            ],
        });
        return TestBed.inject(AppUpdates);
    }

    beforeEach(() => {
        versionUpdates = new Subject();
        unrecoverable = new Subject();
        checkForUpdate = vi.fn(() => Promise.resolve(true));
    });

    const enabled = (): Partial<SwUpdate> => ({ isEnabled: true, versionUpdates, unrecoverable, checkForUpdate });

    it('FR-014: reports the hash of each version that is ready, and nothing else', () => {
        const updates = configure(enabled());
        const ready: string[] = [];
        updates.ready$.subscribe(hash => ready.push(hash));

        versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'b' } });
        versionUpdates.next({ type: 'VERSION_READY', currentVersion: { hash: 'a' }, latestVersion: { hash: 'b' } });
        versionUpdates.next({ type: 'NO_NEW_VERSION_DETECTED', version: { hash: 'b' } });

        expect(ready).toEqual(['b']);
    });

    it('QA 2026-12-06 BUG 3: reports the version the server serves when a check finds nothing new', () => {
        const updates = configure(enabled());
        const served: string[] = [];
        updates.served$.subscribe(hash => served.push(hash));

        versionUpdates.next({ type: 'VERSION_READY', currentVersion: { hash: 'a' }, latestVersion: { hash: 'b' } });
        versionUpdates.next({ type: 'NO_NEW_VERSION_DETECTED', version: { hash: 'a' } });

        expect(served).toEqual(['a']);
    });

    it('spec Edge Cases: a download that fails is logged, and the old version keeps running', () => {
        const updates = configure(enabled());
        const ready: string[] = [];
        updates.ready$.subscribe(hash => ready.push(hash));

        versionUpdates.next({ type: 'VERSION_INSTALLATION_FAILED', version: { hash: 'b' }, error: 'net' });

        expect(ready).toEqual([]);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/could not be installed/i), { version: 'b' });
    });

    it('spec Edge Cases: a broken cached version is reported, so the tab switches when idle', () => {
        const updates = configure(enabled());
        let count = 0;
        updates.unrecoverable$.subscribe(() => count++);
        unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'gone' });
        expect(count).toBe(1);
        expect(logger.warn).toHaveBeenCalled();
    });

    it('FR-013: asks the worker to check, and a failed check is logged, not thrown', async () => {
        const updates = configure(enabled());
        await expect(updates.check()).resolves.toBe(true);
        checkForUpdate.mockRejectedValueOnce(new Error('offline'));
        await expect(updates.check()).resolves.toBe(false);
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/check/i), expect.anything());
    });

    it('FR-020: without the worker (not provided, or not supported) nothing is reported and nothing is checked', async () => {
        for (const updates of [
            configure(null),
            (TestBed.resetTestingModule(), configure({ ...enabled(), isEnabled: false })),
        ]) {
            expect(updates.isEnabled).toBe(false);
            const seen: string[] = [];
            updates.ready$.subscribe(hash => seen.push(hash));
            versionUpdates.next({ type: 'VERSION_READY', currentVersion: { hash: 'a' }, latestVersion: { hash: 'b' } });
            await expect(updates.check()).resolves.toBe(false);
            expect(seen).toEqual([]);
        }
        expect(checkForUpdate).not.toHaveBeenCalled();
    });
});
