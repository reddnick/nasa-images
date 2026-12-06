import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { AppError, isAppError } from '../error/app-error';
import { NETWORK_ONLINE_NOW } from '../lifecycle/online.token';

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

    describe('the account API error envelope (auth/accounts)', () => {
        function failWithBody(
            status: number,
            body: object,
            headers: Readonly<Record<string, string>> = {},
        ): Promise<AppError> {
            return new Promise((resolve, reject) => {
                http.post('/api/v1/sessions', {}).subscribe({
                    next: () => reject(new Error('expected an error')),
                    error: (error: unknown) =>
                        isAppError(error) ? resolve(error) : reject(new Error('expected an AppError')),
                });
                backend.expectOne('/api/v1/sessions').flush(body, { status, statusText: 'x', headers });
            });
        }

        it('FR-022: keeps the stable API code as apiCode and never the server message', async () => {
            const error = await failWithBody(401, {
                error: { code: 'auth.invalid-credentials', message: 'Server text that must not leak.' },
            });
            expect(error).toMatchObject({ code: 'request.rejected', status: 401, apiCode: 'auth.invalid-credentials' });
            expect(error.message).not.toContain('Server text');
            expect(JSON.stringify({ ...error, cause: undefined })).not.toContain('Server text');
        });

        it('FR-003: validation.failed details become field issues', async () => {
            const error = await failWithBody(422, {
                error: {
                    code: 'validation.failed',
                    message: 'x',
                    details: [
                        { path: 'password', message: 'Too short.' },
                        { path: 'email', message: 'Not an email.' },
                    ],
                },
            });
            expect(error.apiCode).toBe('validation.failed');
            expect(error.fieldIssues).toEqual([
                { field: 'password', message: 'Too short.' },
                { field: 'email', message: 'Not an email.' },
            ]);
        });

        it('FR-011: retryAfterSeconds comes from details first', async () => {
            const error = await failWithBody(
                429,
                { error: { code: 'auth.too-many-attempts', message: 'x', details: { retryAfterSeconds: 4 } } },
                { 'Retry-After': '9' },
            );
            expect(error).toMatchObject({ code: 'network.unavailable', apiCode: 'auth.too-many-attempts' });
            expect(error.retryAfterSeconds).toBe(4);
        });

        it('FR-011: retryAfterSeconds falls back to the Retry-After header', async () => {
            const error = await failWithBody(
                429,
                { error: { code: 'auth.too-many-attempts', message: 'x' } },
                { 'Retry-After': '30' },
            );
            expect(error.retryAfterSeconds).toBe(30);
        });

        it('FR-022: a body that is not the envelope maps as before, without API fields', async () => {
            const error = await failWithBody(404, { reason: 'nope' });
            expect(error.code).toBe('request.rejected');
            expect(error.apiCode).toBeUndefined();
            expect(error.fieldIssues).toBeUndefined();
            expect(error.retryAfterSeconds).toBeUndefined();
        });

        it('FR-022: malformed details are ignored rather than trusted', async () => {
            const error = await failWithBody(422, {
                error: { code: 'validation.failed', message: 'x', details: [{ path: 3 }, 'nope'] },
            });
            expect(error.apiCode).toBe('validation.failed');
            expect(error.fieldIssues).toEqual([]);
        });
    });

    describe('while the browser says it is offline (PWA FR-019)', () => {
        beforeEach(() => {
            TestBed.resetTestingModule();
            TestBed.configureTestingModule({
                providers: [
                    provideHttpClient(withInterceptors([errorInterceptor])),
                    provideHttpClientTesting(),
                    { provide: NETWORK_ONLINE_NOW, useValue: (): boolean => false },
                ],
            });
            http = TestBed.inject(HttpClient);
            backend = TestBed.inject(HttpTestingController);
        });

        it("QA 2026-12-06 BUGs 6, 7: the worker's 504 for a request it could not send is network.offline, not a busy service", async () => {
            expect(await failWith(504)).toMatchObject({ code: 'network.offline', status: 504, retryable: true });
        });

        it('QA 2026-12-06 BUGs 6, 7: an answer the server did give keeps its meaning', async () => {
            expect(await failWith(422)).toMatchObject({ code: 'request.rejected', status: 422 });
            expect(await failWith(503)).toMatchObject({ code: 'network.unavailable', status: 503 });
        });
    });
});
