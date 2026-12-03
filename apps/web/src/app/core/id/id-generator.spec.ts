import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../logging/app-logger';

import { IdGenerator } from './id-generator';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('IdGenerator', () => {
    function configure(view: unknown): IdGenerator {
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: view } },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
        });
        return TestBed.inject(IdGenerator);
    }

    it("FR-013: next() is the window's crypto.randomUUID()", () => {
        const ids = configure({ crypto: { randomUUID: () => 'c0ffee00-0000-4000-8000-000000000001' } });
        expect(ids.next()).toBe('c0ffee00-0000-4000-8000-000000000001');
    });

    it('FR-013: every call yields a different UUID in a real browser window', () => {
        const ids = configure(window);
        const first = ids.next();
        const second = ids.next();
        expect(first).toMatch(UUID);
        expect(second).toMatch(UUID);
        expect(first).not.toBe(second);
    });

    it('FR-013: without a window (no crypto at all) ids are still unique and nothing throws', () => {
        const ids = configure(null);
        const first = ids.next();
        const second = ids.next();
        expect(first).not.toBe('');
        expect(first).not.toBe(second);
    });

    it('FR-013: a crypto without randomUUID (insecure context) falls back without throwing', () => {
        const ids = configure({ crypto: {} });
        expect(ids.next()).not.toBe(ids.next());
    });

    it('FR-013: a randomUUID that throws falls back without throwing', () => {
        const ids = configure({
            crypto: {
                randomUUID: (): string => {
                    throw new Error('NotSupportedError');
                },
            },
        });
        expect(ids.next()).not.toBe(ids.next());
    });

    it('FR-013 (review): an engine that refuses randomUUID is reported once, and ids keep coming', () => {
        const ids = configure({
            crypto: {
                randomUUID: () => {
                    throw new Error('SecurityError');
                },
            },
        });
        const logger = TestBed.inject(AppLogger);
        expect(ids.next()).not.toBe(ids.next());
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });
});
