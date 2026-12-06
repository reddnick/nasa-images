import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { noNetworkInterceptor } from './no-network.interceptor';

describe('noNetworkInterceptor (server only)', () => {
    const handleError = vi.fn();

    beforeEach(() => {
        handleError.mockReset();
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([noNetworkInterceptor])),
                provideHttpClientTesting(),
                { provide: ErrorHandler, useValue: { handleError } },
            ],
        });
    });

    afterEach(() => TestBed.inject(HttpTestingController).verify());

    it('FR-005: refuses a request while a page is built — nothing reaches the network', () => {
        let failure: unknown;
        TestBed.inject(HttpClient)
            .get('/api/v1/accounts/me')
            .subscribe({ error: (error: unknown) => (failure = error) });

        TestBed.inject(HttpTestingController).expectNone('/api/v1/accounts/me');
        expect(failure).toBeInstanceOf(Error);
        expect(String(failure)).toContain('prerender.network-refused');
        expect(String(failure)).toContain('GET /api/v1/accounts/me');
    });

    it('FR-005: reports the refusal to the error handler, so the build fails even when the caller catches it', () => {
        TestBed.inject(HttpClient)
            .get('https://images-api.nasa.gov/search?q=moon')
            .subscribe({ error: () => undefined });

        expect(handleError).toHaveBeenCalledTimes(1);
        expect(String(handleError.mock.calls[0]?.[0])).toContain('prerender.network-refused');
    });
});
