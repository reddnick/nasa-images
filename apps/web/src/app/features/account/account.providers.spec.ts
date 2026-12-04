import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideStore, Store } from '@ngrx/store';

import { errorInterceptor } from '../../core/http/error.interceptor';

import { ACCOUNT_PROVIDERS, selectIsSignedIn, selectSession } from './index';

describe('ACCOUNT_PROVIDERS (at the root)', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideRouter([]),
                provideHttpClient(withInterceptors([errorInterceptor])),
                provideHttpClientTesting(),
                provideStore(),
                ACCOUNT_PROVIDERS,
            ],
        });
    });

    afterEach(() => TestBed.inject(HttpTestingController).verify());

    it('FR-008, FR-009: the session is checked once at start-up and the header can read the result', () => {
        const store = TestBed.inject(Store);
        const backend = TestBed.inject(HttpTestingController);
        expect(store.selectSignal(selectSession)()).toEqual({ status: 'checking' });

        backend.expectOne('/api/v1/accounts/me').flush({
            data: {
                id: 'a1',
                email: 'ann@example.com',
                createdAt: '2026-12-03T10:00:00.000Z',
                lastSignInAt: '2026-12-04T08:30:00.000Z',
            },
        });

        expect(store.selectSignal(selectIsSignedIn)()).toBe(true);
    });
});
