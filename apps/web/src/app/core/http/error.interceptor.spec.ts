import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AppError, isAppError } from '../error/app-error';

import { errorInterceptor } from './error.interceptor';

describe('errorInterceptor', () => {
    let http: HttpClient;
    let backend: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideHttpClient(withInterceptors([errorInterceptor])), provideHttpClientTesting()],
        });
        http = TestBed.inject(HttpClient);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => backend.verify());

    function failWith(status: number): Promise<AppError> {
        return new Promise((resolve, reject) => {
            http.get('/x').subscribe({
                next: () => reject(new Error('expected an error')),
                error: (error: unknown) =>
                    isAppError(error)
                        ? resolve(error)
                        : reject(new Error(`expected an AppError, got ${String(error)}`)),
            });
            const request = backend.expectOne('/x');
            if (status === 0) {
                request.error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
            } else {
                request.flush({ reason: 'nope' }, { status, statusText: 'x' });
            }
        });
    }

    it('FR-018: a network failure (status 0) becomes network.offline and is retryable', async () => {
        const error = await failWith(0);
        expect(error).toMatchObject({ code: 'network.offline', status: 0, retryable: true });
        expect(error.message).toMatch(/offline|connection/i);
    });

    it.each([429, 500, 502, 503, 504])(
        'FR-018: a temporary rejection (%i) becomes network.unavailable and is retryable',
        async status => {
            const error = await failWith(status);
            expect(error).toMatchObject({ code: 'network.unavailable', status, retryable: true });
        },
    );

    it.each([400, 403, 404, 422])(
        'FR-018: a client-side rejection (%i) becomes request.rejected and is not retried',
        async status => {
            const error = await failWith(status);
            expect(error).toMatchObject({ code: 'request.rejected', status, retryable: false });
        },
    );

    it('FR-018: keeps the original response as the cause for logging, never in the message', async () => {
        const error = await failWith(503);
        expect(error.cause).toBeDefined();
        expect(error.message).not.toContain('nope');
    });

    it('FR-018: leaves successful responses untouched', async () => {
        const body = new Promise<unknown>(resolve => http.get('/ok').subscribe(resolve));
        backend.expectOne('/ok').flush({ fine: true });
        await expect(body).resolves.toEqual({ fine: true });
    });
});
