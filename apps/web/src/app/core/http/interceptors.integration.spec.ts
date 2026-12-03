import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { cacheInterceptor } from './cache.interceptor';
import { errorInterceptor } from './error.interceptor';
import { CACHE_POLICY, RETRY_POLICY } from './http-context.tokens';
import { retryInterceptor } from './retry.interceptor';

/**
 * The three interceptors as app.config.ts wires them: retry outside, cache,
 * error innermost. The review asked for the one case the isolated specs do
 * not cover — two de-duplicated callers whose shared request fails and is
 * retried (FR-015 × FR-017).
 */
describe('retry → cache → error interceptor chain', () => {
    let http: HttpClient;
    let backend: HttpTestingController;

    const options = {
        context: new HttpContext()
            .set(CACHE_POLICY, { group: 'moon', ttlMs: 60_000 })
            .set(RETRY_POLICY, { delaysMs: [500, 1500] }),
    };

    beforeEach(() => {
        vi.useFakeTimers();
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([retryInterceptor, cacheInterceptor, errorInterceptor])),
                provideHttpClientTesting(),
            ],
        });
        http = TestBed.inject(HttpClient);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        backend.verify();
        vi.useRealTimers();
    });

    it('FR-015, FR-017: two callers sharing one failed request retry it once, and both get the answer', () => {
        const results: unknown[] = [];
        http.get('/search?q=moon', options).subscribe({ next: value => results.push(['a', value]) });
        http.get('/search?q=moon', options).subscribe({ next: value => results.push(['b', value]) });

        backend.expectOne('/search?q=moon').flush(null, { status: 503, statusText: 'down' });
        backend.expectNone('/search?q=moon');

        vi.advanceTimersByTime(500);
        const retried = backend.match('/search?q=moon');
        expect(retried).toHaveLength(1);
        retried[0]?.flush({ ok: true });

        expect(results).toEqual([
            ['a', { ok: true }],
            ['b', { ok: true }],
        ]);
    });

    it('FR-014, FR-017: the answer of a successful retry is cached for the next caller', () => {
        let first: unknown;
        http.get('/search?q=moon', options).subscribe({ next: value => (first = value) });
        backend.expectOne('/search?q=moon').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(500);
        backend.expectOne('/search?q=moon').flush({ ok: true });
        expect(first).toEqual({ ok: true });

        let second: unknown;
        http.get('/search?q=moon', options).subscribe({ next: value => (second = value) });
        backend.expectNone('/search?q=moon');
        expect(second).toEqual({ ok: true });
    });

    it('FR-018: after the last retry both callers receive the same AppError', () => {
        const errors: unknown[] = [];
        http.get('/search?q=moon', options).subscribe({ error: (e: unknown) => errors.push(e) });
        http.get('/search?q=moon', options).subscribe({ error: (e: unknown) => errors.push(e) });

        backend.expectOne('/search?q=moon').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(500);
        backend.expectOne('/search?q=moon').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(1500);
        backend.expectOne('/search?q=moon').flush(null, { status: 503, statusText: 'down' });

        expect(errors).toHaveLength(2);
        expect(errors[0]).toMatchObject({ code: 'network.unavailable', status: 503 });
        expect(errors[1]).toMatchObject({ code: 'network.unavailable', status: 503 });
    });
});
