import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../../../core/logging/app-logger';

import { PENDING_SIGN_OUT_KEY, PendingSignOut } from './pending-sign-out';

describe('PendingSignOut', () => {
    function configure(): PendingSignOut {
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: window } },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
        });
        return TestBed.inject(PendingSignOut);
    }

    afterEach(() => localStorage.clear());

    it('FR-024: nothing is owed on a device that never signed out offline', () => {
        expect(configure().isOwed()).toBe(false);
    });

    it('FR-024: a sign-out made offline is owed to the server, and survives a restart of the app', () => {
        configure().mark(1_000);
        expect(localStorage.getItem(PENDING_SIGN_OUT_KEY)).toBe('{"at":1000}');

        TestBed.resetTestingModule();
        expect(configure().isOwed()).toBe(true);
    });

    it('FR-024: once the server has ended the session, nothing is owed any more', () => {
        const pending = configure();
        pending.mark(1_000);
        pending.settle();
        expect(pending.isOwed()).toBe(false);
        expect(localStorage.getItem(PENDING_SIGN_OUT_KEY)).toBeNull();
    });

    it('FR-024: an unreadable mark still counts as owed — a session must never be left alive by mistake', () => {
        localStorage.setItem(PENDING_SIGN_OUT_KEY, 'garbage');
        expect(configure().isOwed()).toBe(true);
    });

    it('uses the versioned key of the plan', () => {
        expect(PENDING_SIGN_OUT_KEY).toBe('nasa-search.account.pending-sign-out.v1');
    });

    it('FR-024: says whether the debt reached the browser profile; refused, it is held for this session', () => {
        TestBed.configureTestingModule({
            providers: [
                {
                    provide: DOCUMENT,
                    useValue: {
                        defaultView: {
                            localStorage: {
                                getItem: (): null => null,
                                setItem: (): void => {
                                    throw new Error('QuotaExceededError');
                                },
                                removeItem: (): void => undefined,
                            },
                        },
                    },
                },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
        });
        const pending = TestBed.inject(PendingSignOut);
        expect(pending.mark(1_000)).toBe(false);
        expect(pending.isOwed()).toBe(true);
    });

    it('FR-024: a debt stored in the profile says so', () => {
        expect(configure().mark(1_000)).toBe(true);
    });
});
