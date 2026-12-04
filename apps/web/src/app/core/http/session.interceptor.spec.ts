import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { SessionEvents, SessionLossReason } from '../auth/session-events';

import { errorInterceptor } from './error.interceptor';
import { REPORTS_SESSION_LOSS } from './http-context.tokens';
import { sessionInterceptor } from './session.interceptor';

describe('sessionInterceptor', () => {
    let http: HttpClient;
    let backend: HttpTestingController;
    let heard: SessionLossReason[];

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([sessionInterceptor, errorInterceptor])),
                provideHttpClientTesting(),
            ],
        });
        http = TestBed.inject(HttpClient);
        backend = TestBed.inject(HttpTestingController);
        heard = [];
        TestBed.inject(SessionEvents).lost$.subscribe(reason => heard.push(reason));
    });

    afterEach(() => backend.verify());

    function fail(code: string, context?: HttpContext): void {
        http.get('/api/v1/anything', context ? { context } : {}).subscribe({ error: () => undefined });
        backend
            .expectOne('/api/v1/anything')
            .flush({ error: { code, message: 'x' } }, { status: 401, statusText: 'Unauthorized' });
    }

    it('sync FR-017: a 401 auth.session-expired from any domain is reported as session-expired', () => {
        fail('auth.session-expired');
        expect(heard).toEqual(['session-expired']);
    });

    it('sync FR-024: a 401 auth.account-deleted is reported as account-deleted', () => {
        fail('auth.account-deleted');
        expect(heard).toEqual(['account-deleted']);
    });

    it('FR-010: other errors, auth.not-signed-in included, are not a loss', () => {
        fail('auth.not-signed-in');
        fail('auth.invalid-credentials');
        expect(heard).toEqual([]);
    });

    it('FR-008: a request that opted out (the start-up check) is not reported', () => {
        fail('auth.session-expired', new HttpContext().set(REPORTS_SESSION_LOSS, false));
        expect(heard).toEqual([]);
    });

    it('passes the AppError on unchanged, so the caller still sees it', async () => {
        const result = new Promise<unknown>(resolve =>
            http.get('/api/v1/me').subscribe({ error: (error: unknown) => resolve(error) }),
        );
        backend
            .expectOne('/api/v1/me')
            .flush({ error: { code: 'auth.session-expired', message: 'x' } }, { status: 401, statusText: 'x' });
        await expect(result).resolves.toMatchObject({ apiCode: 'auth.session-expired', status: 401 });
    });
});
