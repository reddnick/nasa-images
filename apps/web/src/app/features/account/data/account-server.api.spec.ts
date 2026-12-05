import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Store, provideStore } from '@ngrx/store';

import { ACCOUNT_PROVIDERS, ACCOUNT_SERVER_PROVIDERS, selectAccountHeader } from '../index';

import { AccountApi } from './account.api';

describe('ACCOUNT_SERVER_PROVIDERS (server only)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                provideHttpClient(),
                provideHttpClientTesting(),
                provideStore(),
                ACCOUNT_PROVIDERS,
                ACCOUNT_SERVER_PROVIDERS,
            ],
        });
    });

    afterEach(() => {
        TestBed.inject(HttpTestingController).verify();
        vi.useRealTimers();
    });

    it('FR-014: the session check never answers and sends no request', () => {
        const seen = vi.fn();
        TestBed.inject(AccountApi).me().subscribe({ next: seen, error: seen, complete: seen });

        vi.advanceTimersByTime(60_000);

        TestBed.inject(HttpTestingController).expectNone(() => true);
        expect(seen).not.toHaveBeenCalled();
    });

    it('FR-005, FR-014: the prebuilt header stays "checking" — never signed out, never an email', () => {
        const header = TestBed.inject(Store).selectSignal(selectAccountHeader);

        vi.advanceTimersByTime(60_000);

        expect(header().status).toBe('checking');
    });
});
