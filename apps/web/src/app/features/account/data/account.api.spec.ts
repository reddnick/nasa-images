import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable } from 'rxjs';

import { ACCOUNT_API_BASE_URL } from '../../../core/config/account-api-base-url.token';
import { AppError, isAppError } from '../../../core/error/app-error';
import { errorInterceptor } from '../../../core/http/error.interceptor';
import { REPORTS_SESSION_LOSS, RETRY_POLICY } from '../../../core/http/http-context.tokens';

import { ACCOUNT_REQUEST_TIMEOUT_MS, AccountApi } from './account.api';

const BASE = 'https://accounts.test/api/v1';
const DTO = {
    id: 'a1',
    email: 'ann@example.com',
    createdAt: '2026-12-03T10:00:00.000Z',
    lastSignInAt: '2026-12-04T08:30:00.000Z',
};

describe('AccountApi', () => {
    let api: AccountApi;
    let backend: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([errorInterceptor])),
                provideHttpClientTesting(),
                { provide: ACCOUNT_API_BASE_URL, useValue: BASE },
            ],
        });
        api = TestBed.inject(AccountApi);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        backend.verify();
        vi.useRealTimers();
    });

    function failure<T>(source: Observable<T>): Promise<AppError> {
        return firstValueFrom(source).then(
            () => Promise.reject(new Error('expected an error')),
            (error: unknown) => (isAppError(error) ? error : Promise.reject(new Error('expected an AppError'))),
        );
    }

    function expectCall(method: string, path: string): ReturnType<HttpTestingController['expectOne']> {
        const call = backend.expectOne(
            (request: HttpRequest<unknown>) => request.method === method && request.url === `${BASE}${path}`,
        );
        expect(call.request.withCredentials).toBe(true);
        return call;
    }

    it('FR-009: me() reads GET /accounts/me, unwraps { data } and maps the account', async () => {
        const result = firstValueFrom(api.me());
        expectCall('GET', '/accounts/me').flush({ data: DTO });
        await expect(result).resolves.toEqual(DTO);
    });

    it('FR-008: me() is retried once after 1 s and does not report a lost session (its effect handles it)', () => {
        void firstValueFrom(api.me()).catch(() => undefined);
        const call = expectCall('GET', '/accounts/me');
        expect(call.request.context.get(RETRY_POLICY)).toEqual({ delaysMs: [1000] });
        expect(call.request.context.get(REPORTS_SESSION_LOSS)).toBe(false);
        call.flush({ data: DTO });
    });

    it('FR-001: signUp() posts the credentials to /accounts and returns the account', async () => {
        const result = firstValueFrom(api.signUp({ email: 'ann@example.com', password: 'a long secret' }));
        const call = expectCall('POST', '/accounts');
        expect(call.request.body).toEqual({ email: 'ann@example.com', password: 'a long secret' });
        call.flush({ data: DTO }, { status: 201, statusText: 'Created' });
        await expect(result).resolves.toEqual(DTO);
    });

    it('FR-007: signIn() posts the credentials to /sessions and returns the account', async () => {
        const result = firstValueFrom(api.signIn({ email: 'ann@example.com', password: 'secret' }));
        const call = expectCall('POST', '/sessions');
        expect(call.request.body).toEqual({ email: 'ann@example.com', password: 'secret' });
        call.flush({ data: DTO }, { status: 201, statusText: 'Created' });
        await expect(result).resolves.toEqual(DTO);
    });

    it('FR-010: signOut() deletes /sessions/current and completes on 204', async () => {
        const result = firstValueFrom(api.signOut());
        expectCall('DELETE', '/sessions/current').flush(null, { status: 204, statusText: 'No Content' });
        await expect(result).resolves.toBeUndefined();
    });

    it('PWA FR-024: signOutOwed() deletes /sessions/current without reporting a 401 as a lost session', async () => {
        const result = firstValueFrom(api.signOutOwed());
        const request = expectCall('DELETE', '/sessions/current');
        expect(request.request.context.get(REPORTS_SESSION_LOSS)).toBe(false);
        request.flush(null, { status: 204, statusText: 'No Content' });
        await expect(result).resolves.toBeUndefined();
    });

    it('FR-013: signOutOthers() deletes /sessions/others and completes on 204', async () => {
        const result = firstValueFrom(api.signOutOthers());
        expectCall('DELETE', '/sessions/others').flush(null, { status: 204, statusText: 'No Content' });
        await expect(result).resolves.toBeUndefined();
    });

    it('FR-015: changePassword() puts both passwords to /accounts/me/password', async () => {
        const result = firstValueFrom(api.changePassword({ currentPassword: 'old one!', newPassword: 'new one!!' }));
        const call = expectCall('PUT', '/accounts/me/password');
        expect(call.request.body).toEqual({ currentPassword: 'old one!', newPassword: 'new one!!' });
        call.flush(null, { status: 204, statusText: 'No Content' });
        await expect(result).resolves.toBeUndefined();
    });

    it.each([
        [{ confirmation: 'password', password: 'secret' } as const],
        [{ confirmation: 'email', email: 'ann@example.com' } as const],
    ])('FR-016, FR-017: deleteAccount() sends the confirmation %o as the body of DELETE /accounts/me', async body => {
        const result = firstValueFrom(api.deleteAccount(body));
        const call = expectCall('DELETE', '/accounts/me');
        expect(call.request.body).toEqual(body);
        call.flush(null, { status: 204, statusText: 'No Content' });
        await expect(result).resolves.toBeUndefined();
    });

    it('FR-022: an answer that fails its schema becomes response.invalid', async () => {
        const result = failure(api.me());
        expectCall('GET', '/accounts/me').flush({ data: { id: 'a1' } });
        await expect(result).resolves.toMatchObject({ code: 'response.invalid' });
    });

    it('FR-022: an API error reaches the caller as the mapped AppError', async () => {
        const result = failure(api.signIn({ email: 'ann@example.com', password: 'wrong' }));
        expectCall('POST', '/sessions').flush(
            { error: { code: 'auth.invalid-credentials', message: 'x' } },
            { status: 401, statusText: 'Unauthorized' },
        );
        await expect(result).resolves.toMatchObject({ apiCode: 'auth.invalid-credentials', status: 401 });
    });

    it('FR-022: a request with no answer after 15 s fails as network.unavailable and is aborted', async () => {
        vi.useFakeTimers();
        const result = failure(api.signUp({ email: 'ann@example.com', password: 'a long secret' }));
        const call = expectCall('POST', '/accounts');
        await vi.advanceTimersByTimeAsync(ACCOUNT_REQUEST_TIMEOUT_MS);
        await expect(result).resolves.toMatchObject({ code: 'network.unavailable' });
        expect(call.cancelled).toBe(true);
        expect(ACCOUNT_REQUEST_TIMEOUT_MS).toBe(15_000);
    });
});
