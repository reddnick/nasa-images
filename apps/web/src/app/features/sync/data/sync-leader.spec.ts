import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { SYNC_CONFIG, DEFAULT_SYNC_CONFIG } from '../../../core/config/sync-config.token';
import { AppLogger } from '../../../core/logging/app-logger';

import { SyncLeader } from './sync-leader';

/** A Web Locks API that grants the lock only when the test says so. */
class FakeLocks {
    readonly requests: { name: string; grant: () => Promise<unknown> }[] = [];
    failWith: Error | null = null;
    throwWith: Error | null = null;

    request(name: string, callback: (lock: unknown) => Promise<unknown>): Promise<unknown> {
        if (this.throwWith) throw this.throwWith;
        if (this.failWith) return Promise.reject(this.failWith);
        return new Promise((resolve, reject) => {
            this.requests.push({ name, grant: () => callback({ name }).then(resolve, reject) });
        });
    }
}

describe('SyncLeader', () => {
    let warn: ReturnType<typeof vi.fn>;

    function configure(navigator: unknown): SyncLeader {
        warn = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: navigator === undefined ? null : { navigator } } },
                { provide: AppLogger, useValue: { warn, error: vi.fn() } },
                { provide: SYNC_CONFIG, useValue: { ...DEFAULT_SYNC_CONFIG, leaderLock: 'test.leader' } },
            ],
        });
        return TestBed.inject(SyncLeader);
    }

    function watch(leader: SyncLeader): boolean[] {
        const seen: boolean[] = [];
        leader.isLeader$.subscribe(isLeader => seen.push(isLeader));
        return seen;
    }

    it('FR-019: the tab that holds the lock leads; until then it follows', async () => {
        const locks = new FakeLocks();
        const seen = watch(configure({ locks }));
        expect(seen).toEqual([false]);
        expect(locks.requests.map(request => request.name)).toEqual(['test.leader']);

        void locks.requests[0]?.grant();
        await Promise.resolve();
        expect(seen).toEqual([false, true]);
    });

    it('FR-019: the lock is asked for once, however many listen, and a late listener hears the current state', async () => {
        const locks = new FakeLocks();
        const leader = configure({ locks });
        watch(leader);
        void locks.requests[0]?.grant();
        await Promise.resolve();

        expect(watch(leader)).toEqual([true]);
        expect(locks.requests).toHaveLength(1);
    });

    it('FR-019: nothing is asked for until someone listens — a signed-out tab never competes', () => {
        const locks = new FakeLocks();
        configure({ locks });
        expect(locks.requests).toHaveLength(0);
    });

    it('FR-019: the lock is held while the tab lives and let go when the app is torn down', async () => {
        const locks = new FakeLocks();
        const leader = configure({ locks });
        watch(leader);
        let released = false;
        void locks.requests[0]?.grant().then(() => (released = true));
        await Promise.resolve();
        expect(released).toBe(false);

        TestBed.resetTestingModule();
        await new Promise(resolve => setTimeout(resolve));
        expect(released).toBe(true);
    });

    it('FR-019: without Web Locks every tab leads — repeats are harmless, the account answers them from receipts', () => {
        expect(watch(configure({}))).toEqual([true]);
        TestBed.resetTestingModule();
        expect(watch(configure(undefined))).toEqual([true]);
    });

    it('FR-019: a lock the browser refuses makes this tab lead, and says so in the log', async () => {
        const locks = new FakeLocks();
        locks.failWith = new Error('SecurityError');
        const seen = watch(configure({ locks }));
        await Promise.resolve();
        await Promise.resolve();
        expect(seen).toEqual([false, true]);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('FR-019: a Web Locks API that throws instead of refusing makes this tab lead too, and says so in the log', () => {
        const locks = new FakeLocks();
        locks.throwWith = new TypeError('locks.request is not a function of this realm');
        const seen = watch(configure({ locks }));
        expect(seen).toEqual([false, true]);
        expect(warn).toHaveBeenCalledTimes(1);
    });
});
