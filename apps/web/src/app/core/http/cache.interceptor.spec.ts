import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { SEARCH_CONFIG } from '../config/search-config.token';

import { cacheInterceptor } from './cache.interceptor';
import { CACHE_POLICY } from './http-context.tokens';

describe('cacheInterceptor', () => {
    let http: HttpClient;
    let backend: HttpTestingController;

    const cached = (group: string, ttlMs?: number): { context: HttpContext } => ({
        context: new HttpContext().set(CACHE_POLICY, { group, ttlMs }),
    });

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'] });
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([cacheInterceptor])),
                provideHttpClientTesting(),
                {
                    provide: SEARCH_CONFIG,
                    useValue: {
                        pauseMs: 300,
                        minLength: 2,
                        maxLength: 100,
                        batchSize: 50,
                        prefetchRows: 40,
                        browseCap: 10_000,
                        cacheTtlMs: 1_000,
                        cacheMaxGroups: 2,
                        retryDelaysMs: [],
                    },
                },
            ],
        });
        http = TestBed.inject(HttpClient);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        backend.verify();
        vi.useRealTimers();
    });

    it('FR-014: a GET without a cache policy always reaches the backend', async () => {
        const first = firstValueFrom(http.get('/plain'));
        backend.expectOne('/plain').flush({ n: 1 });
        await first;
        const second = firstValueFrom(http.get('/plain'));
        backend.expectOne('/plain').flush({ n: 2 });
        await expect(second).resolves.toEqual({ n: 2 });
    });

    it('FR-014: a second GET for the same URL within the TTL is served from memory', async () => {
        const first = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectOne('/search?q=moon&page=1').flush({ hits: 1 });
        await first;
        const second = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectNone('/search?q=moon&page=1');
        await expect(second).resolves.toEqual({ hits: 1 });
    });

    it('FR-014: the URL including its query is the key — another page is a miss', async () => {
        const first = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectOne('/search?q=moon&page=1').flush({ page: 1 });
        await first;
        const second = firstValueFrom(http.get('/search?q=moon&page=2', cached('moon')));
        backend.expectOne('/search?q=moon&page=2').flush({ page: 2 });
        await expect(second).resolves.toEqual({ page: 2 });
    });

    it('FR-014: after the TTL the same GET reaches the backend again', async () => {
        const first = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectOne('/search?q=moon&page=1').flush({ v: 'old' });
        await first;
        vi.advanceTimersByTime(1_000);
        const second = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectOne('/search?q=moon&page=1').flush({ v: 'new' });
        await expect(second).resolves.toEqual({ v: 'new' });
    });

    it('FR-014: a per-request TTL in the policy overrides the configured one', async () => {
        const first = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon', 5_000)));
        backend.expectOne('/search?q=moon&page=1').flush({ v: 'old' });
        await first;
        vi.advanceTimersByTime(4_000);
        const second = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon', 5_000)));
        backend.expectNone('/search?q=moon&page=1');
        await expect(second).resolves.toEqual({ v: 'old' });
    });

    it('FR-014: the cache keeps at most the configured number of phrase groups', async () => {
        for (const phrase of ['a', 'b', 'c']) {
            const call = firstValueFrom(http.get(`/search?q=${phrase}`, cached(phrase)));
            backend.expectOne(`/search?q=${phrase}`).flush({ phrase });
            await call;
        }
        const again = firstValueFrom(http.get('/search?q=a', cached('a')));
        backend.expectOne('/search?q=a').flush({ phrase: 'a2' });
        await expect(again).resolves.toEqual({ phrase: 'a2' });
    });

    it('FR-015: two identical GETs in flight share one backend request', async () => {
        const first = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        const second = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectOne('/search?q=moon&page=1').flush({ shared: true });
        await expect(first).resolves.toEqual({ shared: true });
        await expect(second).resolves.toEqual({ shared: true });
    });

    it('FR-015: abandoning the first subscriber does not cancel the request for the second', async () => {
        const subscription = http.get('/search?q=moon&page=1', cached('moon')).subscribe();
        const second = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        subscription.unsubscribe();
        const request = backend.expectOne('/search?q=moon&page=1');
        expect(request.cancelled).toBe(false);
        request.flush({ survived: true });
        await expect(second).resolves.toEqual({ survived: true });
    });

    it('FR-015: a subscriber that leaves and an identical one that arrives in the same tick share the request (QA bug)', async () => {
        const first = http.get('/search?q=moon&page=1', cached('moon')).subscribe();
        first.unsubscribe();
        const second = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        const request = backend.expectOne('/search?q=moon&page=1');
        expect(request.cancelled).toBe(false);
        request.flush({ joined: true });
        await expect(second).resolves.toEqual({ joined: true });
    });

    it('FR-005: a request abandoned by every subscriber is aborted on the next tick', async () => {
        const subscription = http.get('/search?q=moon&page=1', cached('moon')).subscribe();
        const request = backend.expectOne('/search?q=moon&page=1');
        subscription.unsubscribe();
        expect(request.cancelled).toBe(false);
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(request.cancelled).toBe(true);
    });

    it('FR-014: a failed response is not cached and the next GET tries again', async () => {
        const first = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectOne('/search?q=moon&page=1').flush(null, { status: 503, statusText: 'down' });
        await expect(first).rejects.toBeDefined();
        const second = firstValueFrom(http.get('/search?q=moon&page=1', cached('moon')));
        backend.expectOne('/search?q=moon&page=1').flush({ recovered: true });
        await expect(second).resolves.toEqual({ recovered: true });
    });

    it('review MEDIUM 3: an answer the policy says is not valid is passed on but never cached', async () => {
        const isValid = (body: unknown): boolean => typeof body === 'object' && body !== null && 'ok' in body;
        const policy = { context: new HttpContext().set(CACHE_POLICY, { group: 'moon', isValid }) };
        const first = firstValueFrom(http.get('/search?q=moon', policy));
        backend.expectOne('/search?q=moon').flush({ broken: true });
        await expect(first).resolves.toEqual({ broken: true });

        const second = firstValueFrom(http.get('/search?q=moon', policy));
        backend.expectOne('/search?q=moon').flush({ ok: 1 });
        await expect(second).resolves.toEqual({ ok: 1 });
        const third = firstValueFrom(http.get('/search?q=moon', policy));
        backend.expectNone('/search?q=moon');
        await expect(third).resolves.toEqual({ ok: 1 });
    });

    it('FR-014: non-GET requests are never cached or shared', async () => {
        const first = firstValueFrom(http.post('/search', {}, cached('moon')));
        const second = firstValueFrom(http.post('/search', {}, cached('moon')));
        const requests = backend.match('/search');
        expect(requests).toHaveLength(2);
        requests[0]?.flush({ n: 1 });
        requests[1]?.flush({ n: 2 });
        await expect(first).resolves.toEqual({ n: 1 });
        await expect(second).resolves.toEqual({ n: 2 });
    });
});
