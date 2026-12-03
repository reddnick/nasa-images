import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { mergeMap, Observable, of, throwError } from 'rxjs';

import { NASA_API_BASE_URL } from '../../../core/config/nasa-api-base-url.token';
import { SEARCH_CONFIG } from '../../../core/config/search-config.token';
import { createAppError } from '../../../core/error/app-error';
import { CACHE_POLICY, RETRY_POLICY } from '../../../core/http/http-context.tokens';
import { AppLogger } from '../../../core/logging/app-logger';

import { toSearchBatch } from './nasa-images.mapper';
import { nasaSearchResponseSchema } from './nasa-images.schemas';
import { SearchBatch } from './search.models';

/**
 * The only place that talks to the NASA Image Library (ADR-0003, plan § API
 * contract). One method, one endpoint: a page of still images for a
 * normalised phrase. The request opts into the response cache, grouped by
 * phrase (FR-014), and into retries of transient failures (FR-017); the
 * answer is validated before it becomes a batch.
 */
@Injectable({ providedIn: 'root' })
export class NasaImagesApi {
    private readonly http = inject(HttpClient);
    private readonly baseUrl = inject(NASA_API_BASE_URL);
    private readonly config = inject(SEARCH_CONFIG);
    private readonly logger = inject(AppLogger);

    search(phrase: string, page: number): Observable<SearchBatch> {
        const params = new HttpParams({
            fromObject: {
                q: phrase,
                media_type: 'image',
                page: String(page),
                page_size: String(this.config.batchSize),
            },
        });
        const context = new HttpContext()
            .set(CACHE_POLICY, { group: phrase, ttlMs: this.config.cacheTtlMs })
            .set(RETRY_POLICY, { delaysMs: this.config.retryDelaysMs });

        return this.http
            .get<unknown>(`${this.baseUrl}/search`, { params, context })
            .pipe(mergeMap(body => this.toBatch(body, phrase, page)));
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
