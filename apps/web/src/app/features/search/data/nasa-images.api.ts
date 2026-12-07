import { HttpClient, HttpContext, HttpParams, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, mergeMap, Observable, of, throwError } from 'rxjs';

import { NASA_API_BASE_URL } from '../../../core/config/nasa-api-base-url.token';
import { SEARCH_CONFIG } from '../../../core/config/search-config.token';
import { createAppError } from '../../../core/error/app-error';
import { CACHE_POLICY, RETRY_POLICY } from '../../../core/http/http-context.tokens';
import { AppLogger } from '../../../core/logging/app-logger';
import { isRecord } from '../../../core/validation/checked';

import { toSearchBatch, toSearchResult } from './nasa-images.mapper';
import { nasaItemSchema, nasaSearchResponseSchema } from './nasa-images.schemas';
import { FetchedBatch, SearchBatch, SearchResult } from './search.models';

/**
 * annotations/annotated-images D3: every lookup by id shares one cache group, so scrolling a long list of
 * annotated images never evicts the phrases the search keeps (typeahead FR-014 caps the groups at 50).
 */
const LOOKUP_CACHE_GROUP = 'nasa_id';

/**
 * The only place that talks to the NASA Image Library (ADR-0003, plan § API
 * contract). One endpoint: a page of still images for a normalised phrase,
 * or one image by its id (annotations/annotated-images D1). The request opts into the response cache, grouped by
 * phrase (FR-014), and into retries of transient failures (FR-017); the
 * answer is validated before it becomes a batch.
 */
@Injectable({ providedIn: 'root' })
export class NasaImagesApi {
    private readonly http = inject(HttpClient);
    private readonly baseUrl = inject(NASA_API_BASE_URL);
    private readonly config = inject(SEARCH_CONFIG);
    private readonly logger = inject(AppLogger);

    /**
     * A page of results and the time it was fetched (PWA FR-007): the answer's `Date` header, which
     * a batch served from the memory cache keeps; when the header is missing or not exposed to the
     * app, the time it was received.
     */
    search(phrase: string, page: number): Observable<FetchedBatch> {
        const params = new HttpParams({
            fromObject: {
                q: phrase,
                media_type: 'image',
                page: String(page),
                page_size: String(this.config.batchSize),
            },
        });
        const context = new HttpContext()
            .set(CACHE_POLICY, { group: phrase, ttlMs: this.config.cacheTtlMs, isValid: isSearchAnswer })
            .set(RETRY_POLICY, { delaysMs: this.config.retryDelaysMs });

        return this.http
            .get<unknown>(`${this.baseUrl}/search`, { params, context, observe: 'response' })
            .pipe(
                mergeMap((response: HttpResponse<unknown>) =>
                    this.toBatch(response.body, phrase, page).pipe(
                        map(batch => ({ batch, fetchedAt: fetchedAt(response) })),
                    ),
                ),
            );
    }

    /**
     * annotations/annotated-images D1: the library's item for an image id — its title, thumbnail and
     * larger picture — or `null` when the library no longer has it (FR-016). The search by `nasa_id` is
     * a text search, so only an exact id counts.
     */
    lookup(id: string): Observable<SearchResult | null> {
        const params = new HttpParams({ fromObject: { nasa_id: id, media_type: 'image' } });
        const context = new HttpContext()
            .set(CACHE_POLICY, { group: LOOKUP_CACHE_GROUP, ttlMs: this.config.cacheTtlMs, isValid: isSearchAnswer })
            .set(RETRY_POLICY, { delaysMs: this.config.retryDelaysMs });

        return this.http.get<unknown>(`${this.baseUrl}/search`, { params, context }).pipe(
            mergeMap(body => {
                const parsed = nasaSearchResponseSchema.safeParse(body);
                if (!parsed.success) {
                    return throwError(() => createAppError('response.invalid', { cause: parsed.error }));
                }
                for (const raw of parsed.data.collection.items) {
                    if (!claims(raw, id)) continue;
                    const item = nasaItemSchema.safeParse(raw);
                    const result = item.success ? toSearchResult(item.data) : null;
                    if (result?.id === id) return of(result);
                    // The library has the image but the app cannot read it: a failure, asked again later —
                    // never "missing", which the panel would keep for the session (review HIGH 2).
                    this.logger.warn('NASA lookup answer had the image but the app could not read it', { id });
                    return throwError(() =>
                        createAppError('response.invalid', { cause: item.success ? 'no data entry' : item.error }),
                    );
                }
                return of(null);
            }),
        );
    }

    /** AppError stays a plain object (it lives in NgRx state), so it is raised as a notification, never thrown. */
    private toBatch(body: unknown, phrase: string, page: number): Observable<SearchBatch> {
        const parsed = nasaSearchResponseSchema.safeParse(body);
        if (!parsed.success) {
            return throwError(() => createAppError('response.invalid', { cause: parsed.error }));
        }
        const { batch, dropped } = toSearchBatch(parsed.data, phrase, page);
        if (dropped > 0) {
            // A schema drift would otherwise shrink every page silently while the total still looks right.
            this.logger.warn('NASA answer had items the app could not read', { phrase, page, dropped });
        }
        return of(batch);
    }
}

function fetchedAt(response: HttpResponse<unknown>): number {
    const date = Date.parse(response.headers.get('Date') ?? '');
    return Number.isNaN(date) ? Date.now() : date;
}

/** Whether a raw item, valid or not, says it is the image `id` — its first data entry's `nasa_id`. */
function claims(raw: unknown, id: string): boolean {
    if (!isRecord(raw)) return false;
    const data: unknown = raw['data'];
    const entry: unknown = Array.isArray(data) ? data.at(0) : undefined;
    return isRecord(entry) && entry['nasa_id'] === id;
}

/** Review MEDIUM 3: only an answer of the search envelope's shape is kept in the response cache. */
function isSearchAnswer(body: unknown): boolean {
    return nasaSearchResponseSchema.safeParse(body).success;
}
