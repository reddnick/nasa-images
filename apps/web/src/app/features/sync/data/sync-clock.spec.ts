import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { ChangeIds, SyncClock } from './sync-clock';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('SyncClock', () => {
    afterEach(() => vi.restoreAllMocks());

    it('ADR-0009: two changes in one millisecond still have an order', () => {
        vi.spyOn(Date, 'now').mockReturnValue(1_000);
        const clock = new SyncClock();
        expect([clock.now(), clock.now(), clock.now()]).toEqual([1_000, 1_001, 1_002]);
    });

    it('follows the device clock when it moves on', () => {
        const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
        const clock = new SyncClock();
        clock.now();
        now.mockReturnValue(5_000);
        expect(clock.now()).toBe(5_000);
    });
});

describe('ChangeIds', () => {
    function configure(crypto: Partial<Crypto> | undefined): ChangeIds {
        TestBed.configureTestingModule({
            providers: [{ provide: DOCUMENT, useValue: { defaultView: crypto === undefined ? null : { crypto } } }],
        });
        return TestBed.inject(ChangeIds);
    }

    it('FR-015: the browser’s own UUID where it has one', () => {
        const ids = configure({ randomUUID: () => '0b6d8f3e-6c1a-4f2b-9a1e-3c5d7e9f1a2b' });
        expect(ids.next()).toBe('0b6d8f3e-6c1a-4f2b-9a1e-3c5d7e9f1a2b');
    });

    it('FR-015: a version-4 UUID from random bytes in an insecure context', () => {
        const ids = configure({ getRandomValues: <T extends ArrayBufferView | null>(array: T): T => array });
        expect(ids.next()).toMatch(UUID_V4);
    });

    it('FR-015: a version-4 UUID without any crypto, each one different', () => {
        const ids = configure(undefined);
        const first = ids.next();
        expect(first).toMatch(UUID_V4);
        expect(ids.next()).not.toBe(first);
    });
});
