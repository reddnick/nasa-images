import { HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { NASA_API_BASE_URL } from '../../../core/config/nasa-api-base-url.token';
import { SEARCH_CONFIG, SearchConfig } from '../../../core/config/search-config.token';
import { isAppError } from '../../../core/error/app-error';
import { CACHE_POLICY, RETRY_POLICY } from '../../../core/http/http-context.tokens';
import { AppLogger } from '../../../core/logging/app-logger';

import { NasaImagesApi } from './nasa-images.api';

const BASE = 'https://nasa.test';
const CONFIG: SearchConfig = {
    pauseMs: 300,
    minLength: 2,
    maxLength: 100,
    batchSize: 25,
    prefetchRows: 40,
    browseCap: 10_000,
    cacheTtlMs: 4_000,
    cacheMaxGroups: 50,
    retryDelaysMs: [100, 200],
};

const VALID_BODY = {
    collection: {
        metadata: { total_hits: 20_299 },
        items: [
            {
                data: [{ nasa_id: 'PIA12235', title: 'Nearside of the Moon', date_created: '2009-09-24T18:00:22Z' }],
                links: [{ href: 'https://images-assets.nasa.gov/image/PIA12235/PIA12235~thumb.jpg', rel: 'preview' }],
            },
        ],
    },
};

describe('NasaImagesApi', () => {
    let api: NasaImagesApi;
    let backend: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(),
                provideHttpClientTesting(),
                { provide: NASA_API_BASE_URL, useValue: BASE },
                { provide: SEARCH_CONFIG, useValue: CONFIG },
                { provide: AppLogger, useValue: { warn: vi.fn(), error: vi.fn() } },
            ],
        });
        api = TestBed.inject(NasaImagesApi);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => backend.verify());

    const isSearch = (request: HttpRequest<unknown>): boolean =>
        request.method === 'GET' && request.url === `${BASE}/search`;

    it('FR-008: asks the source for still images of the phrase, one batch of the configured size', async () => {
        const call = firstValueFrom(api.search('moon landing', 3));
        const request = backend.expectOne(isSearch);
        expect(request.request.params.get('q')).toBe('moon landing');
        expect(request.request.params.get('media_type')).toBe('image');
        expect(request.request.params.get('page')).toBe('3');
        expect(request.request.params.get('page_size')).toBe('25');
        expect(request.request.urlWithParams).toContain('q=moon%20landing');
        request.flush(VALID_BODY);
        await call;
    });

    it('FR-014, FR-017: the request opts into the cache (grouped by phrase) and into retries from the config', async () => {
        const call = firstValueFrom(api.search('moon', 1));
        const request = backend.expectOne(isSearch);
        expect(request.request.context.get(CACHE_POLICY)).toMatchObject({ group: 'moon', ttlMs: 4_000 });
        // Review MEDIUM 3: only an answer of the expected shape is kept in the cache.
        const isValid = request.request.context.get(CACHE_POLICY)?.isValid;
        expect(isValid?.(VALID_BODY)).toBe(true);
        expect(isValid?.({ reason: 'Maximum number of search results have been displayed.' })).toBe(false);
        expect(request.request.context.get(RETRY_POLICY)).toEqual({ delaysMs: [100, 200] });
        request.flush(VALID_BODY);
        await call;
    });

    it('FR-008: a valid answer becomes a batch with the phrase, page, total and mapped rows', async () => {
        const call = firstValueFrom(api.search('moon', 2));
        backend.expectOne(isSearch).flush(VALID_BODY);
        await expect(call).resolves.toMatchObject({
            batch: {
                phrase: 'moon',
                page: 2,
                total: 20_299,
                results: [{ id: 'PIA12235', title: 'Nearside of the Moon' }],
            },
        });
    });

    it('FR-008: items the app cannot read are dropped and counted in a warning; the batch still arrives', async () => {
        const logger = TestBed.inject(AppLogger);
        const call = firstValueFrom(api.search('moon', 2));
        backend.expectOne(isSearch).flush({
            collection: { metadata: { total_hits: 2 }, items: [VALID_BODY.collection.items[0], { nonsense: true }] },
        });
        await expect(call).resolves.toMatchObject({ batch: { results: [{ id: 'PIA12235' }] } });
        expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/could not read/), {
            phrase: 'moon',
            page: 2,
            dropped: 1,
        });
    });

    it('FR-008: an answer that does not match the schema fails as response.invalid, not as data', async () => {
        const call = firstValueFrom(api.search('moon', 1));
        backend.expectOne(isSearch).flush({ reason: 'Maximum number of search results have been displayed.' });
        const error: unknown = await call.catch((e: unknown) => e);
        expect(isAppError(error) && error.code).toBe('response.invalid');
        expect(isAppError(error) && error.retryable).toBe(false);
    });

    it("PWA FR-007: a batch carries the time it was fetched, from the answer's Date header", async () => {
        const call = firstValueFrom(api.search('moon', 1));
        backend.expectOne(isSearch).flush(VALID_BODY, { headers: { Date: 'Sun, 06 Dec 2026 11:00:00 GMT' } });
        await expect(call).resolves.toMatchObject({ fetchedAt: Date.UTC(2026, 11, 6, 11, 0, 0) });
    });

    it('PWA FR-007: without a readable Date header the batch carries the time it was received', async () => {
        vi.setSystemTime(Date.UTC(2026, 11, 6, 12, 0, 0));
        const call = firstValueFrom(api.search('moon', 1));
        backend.expectOne(isSearch).flush(VALID_BODY, { headers: { Date: 'not a date' } });
        await expect(call).resolves.toMatchObject({ fetchedAt: Date.UTC(2026, 11, 6, 12, 0, 0) });
        vi.useRealTimers();
    });
    describe('lookup (annotations/annotated-images D1)', () => {
        const item = (id: string, title = `Title ${id}`): (typeof VALID_BODY.collection.items)[number] => ({
            data: [{ nasa_id: id, title, date_created: '2009-09-24T18:00:22Z' }],
            links: [{ href: `https://images-assets.nasa.gov/image/${id}/${id}~thumb.jpg`, rel: 'preview' }],
        });
        const answer = (...items: (typeof VALID_BODY.collection.items)[number][]): typeof VALID_BODY => ({
            collection: { metadata: { total_hits: items.length }, items },
        });

        it('FR-007, FR-018: asks the library for the still image with that nasa_id', async () => {
            const call = firstValueFrom(api.lookup('PIA 12235&x'));
            const request = backend.expectOne(isSearch);
            expect(request.request.params.get('nasa_id')).toBe('PIA 12235&x');
            expect(request.request.params.get('media_type')).toBe('image');
            expect(request.request.params.has('q')).toBe(false);
            // The id travels as one encoded query parameter, never as part of the path.
            expect(request.request.urlWithParams).toContain('nasa_id=PIA%2012235%26x');
            request.flush(answer());
            await call;
        });

        it('FR-007: the item whose nasa_id is exactly the id becomes a result, even when another comes first', async () => {
            const call = firstValueFrom(api.lookup('PIA12235'));
            backend.expectOne(isSearch).flush(answer(item('PIA12235-B', 'Other'), item('PIA12235', 'Nearside')));
            await expect(call).resolves.toMatchObject({
                id: 'PIA12235',
                title: 'Nearside',
                thumbnailUrl: 'https://images-assets.nasa.gov/image/PIA12235/PIA12235~thumb.jpg',
            });
        });

        it('FR-016: no item with that exact id means the library no longer has the image: null', async () => {
            const call = firstValueFrom(api.lookup('PIA12235'));
            backend.expectOne(isSearch).flush(answer(item('PIA12235-B')));
            await expect(call).resolves.toBeNull();
        });

        it('review HIGH 2: the image listed but unreadable is a logged, retryable failure — not "missing"', async () => {
            const logger = TestBed.inject(AppLogger);
            const call = firstValueFrom(api.lookup('PIA12235'));
            backend.expectOne(isSearch).flush({
                collection: {
                    metadata: { total_hits: 2 },
                    items: [item('PIA12235-B'), { data: [{ nasa_id: 'PIA12235', title: 42 }], links: [] }],
                },
            });
            const error: unknown = await call.catch((e: unknown) => e);
            expect(isAppError(error) && error.code).toBe('response.invalid');
            expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/could not read/), { id: 'PIA12235' });
        });

        it('review HIGH 2: an item without a data entry for the id is still "missing", without a warning', async () => {
            const logger = TestBed.inject(AppLogger);
            const call = firstValueFrom(api.lookup('PIA12235'));
            backend.expectOne(isSearch).flush(answer(item('PIA12235-B')));
            await expect(call).resolves.toBeNull();
            expect(logger.warn).not.toHaveBeenCalled();
        });

        it('FR-016: an answer that does not match the schema fails as response.invalid', async () => {
            const call = firstValueFrom(api.lookup('PIA12235'));
            backend.expectOne(isSearch).flush({ reason: 'nope' });
            const error: unknown = await call.catch((e: unknown) => e);
            expect(isAppError(error) && error.code).toBe('response.invalid');
        });

        it('D3, typeahead FR-014, FR-017: lookups share one cache group, so they never evict a phrase, and retry like a search', async () => {
            const call = firstValueFrom(api.lookup('PIA12235'));
            const request = backend.expectOne(isSearch);
            expect(request.request.context.get(CACHE_POLICY)).toMatchObject({ group: 'nasa_id', ttlMs: 4_000 });
            expect(request.request.context.get(CACHE_POLICY)?.isValid?.({ reason: 'nope' })).toBe(false);
            expect(request.request.context.get(RETRY_POLICY)).toEqual({ delaysMs: [100, 200] });
            request.flush(answer(item('PIA12235')));
            await call;
        });
    });
});
