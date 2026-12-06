import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AppError, isAppError } from '../error/app-error';
import { NETWORK_ONLINE_NOW } from '../lifecycle/online.token';

import { errorInterceptor } from './error.interceptor';
import { RETRY_POLICY } from './http-context.tokens';
import { retryInterceptor } from './retry.interceptor';

describe('retryInterceptor', () => {
    let http: HttpClient;
    let backend: HttpTestingController;
    let isOnline: boolean;

    const retried = { context: new HttpContext().set(RETRY_POLICY, { delaysMs: [500, 1500] }) };

    beforeEach(() => {
        vi.useFakeTimers();
        isOnline = true;
        TestBed.configureTestingModule({
            providers: [
                { provide: NETWORK_ONLINE_NOW, useValue: () => isOnline },
                provideHttpClient(withInterceptors([retryInterceptor, errorInterceptor])),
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

    /** Subscribes and reports the outcome without throwing inside the test body. */
    function call(options?: { context: HttpContext }): { result: () => unknown; error: () => AppError | undefined } {
        let result: unknown;
        let error: AppError | undefined;
        http.get('/x', options).subscribe({
            next: value => (result = value),
            error: (e: unknown) => {
                if (isAppError(e)) error = e;
            },
        });
        return { result: () => result, error: () => error };
    }

    it('FR-017: a temporary failure is retried after 500 ms, then after 1 500 ms, and the third answer wins', () => {
        const outcome = call(retried);
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });

        backend.expectNone('/x');
        vi.advanceTimersByTime(499);
        backend.expectNone('/x');
        vi.advanceTimersByTime(1);
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });

        vi.advanceTimersByTime(1499);
        backend.expectNone('/x');
        vi.advanceTimersByTime(1);
        backend.expectOne('/x').flush({ ok: true });

        expect(outcome.result()).toEqual({ ok: true });
        expect(outcome.error()).toBeUndefined();
    });

    it('FR-017: a network failure (status 0) is retried too', () => {
        const outcome = call(retried);
        backend.expectOne('/x').error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
        vi.advanceTimersByTime(500);
        backend.expectOne('/x').flush({ ok: true });
        expect(outcome.result()).toEqual({ ok: true });
    });

    it('FR-017: a rate limit (429) is retried', () => {
        const outcome = call(retried);
        backend.expectOne('/x').flush(null, { status: 429, statusText: 'slow down' });
        vi.advanceTimersByTime(500);
        backend.expectOne('/x').flush({ ok: true });
        expect(outcome.result()).toEqual({ ok: true });
    });

    it('FR-017: after the last retry fails, the error reaches the caller as an AppError', () => {
        const outcome = call(retried);
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(500);
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(1500);
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(10_000);
        backend.expectNone('/x');
        expect(outcome.error()).toMatchObject({ code: 'network.unavailable', status: 503 });
    });

    it('FR-017: a client-side rejection (404) is not retried', () => {
        const outcome = call(retried);
        backend.expectOne('/x').flush(null, { status: 404, statusText: 'nope' });
        vi.advanceTimersByTime(10_000);
        backend.expectNone('/x');
        expect(outcome.error()).toMatchObject({ code: 'request.rejected', status: 404 });
    });

    it('FR-017: a request without a retry policy is never retried', () => {
        const outcome = call();
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(10_000);
        backend.expectNone('/x');
        expect(outcome.error()).toMatchObject({ code: 'network.unavailable' });
    });

    it('FR-017: abandoning the request during the wait cancels the retry', () => {
        const subscription = http.get('/x', retried).subscribe({ error: () => undefined });
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });
        subscription.unsubscribe();
        vi.advanceTimersByTime(10_000);
        backend.expectNone('/x');
    });

    it('FR-012, FR-009: offline, a failed request is not retried and its error reaches the caller at once', () => {
        isOnline = false;
        const outcome = call(retried);
        backend.expectOne('/x').error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

        expect(outcome.error()).toMatchObject({ code: 'network.offline', status: 0 });
        vi.advanceTimersByTime(10_000);
        backend.expectNone('/x');
    });

    it('FR-012: a connection lost between attempts stops the retries at the next failure', () => {
        const outcome = call(retried);
        backend.expectOne('/x').flush(null, { status: 503, statusText: 'down' });
        vi.advanceTimersByTime(500);

        isOnline = false;
        backend.expectOne('/x').error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

        expect(outcome.error()).toMatchObject({ code: 'network.offline', status: 0 });
        vi.advanceTimersByTime(10_000);
        backend.expectNone('/x');
    });
});
