import { HttpEvent, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { SEARCH_CONFIG } from '../config/search-config.token';

import { GroupedLruCache } from './lru-cache';

/**
 * Holds what `cacheInterceptor` remembers: completed responses (bounded,
 * with TTL — FR-014) and requests still in flight, so identical concurrent
 * GETs share one network call (FR-015). A service rather than module state
 * so tests get a fresh instance and the devtools can clear it.
 */
@Injectable({ providedIn: 'root' })
export class HttpResponseCache {
    private readonly config = inject(SEARCH_CONFIG);
    private readonly responses = new GroupedLruCache<HttpResponse<unknown>>({
        maxGroups: this.config.cacheMaxGroups,
        ttlMs: this.config.cacheTtlMs,
    });
    private readonly inFlight = new Map<string, Observable<HttpEvent<unknown>>>();

    get(group: string, key: string): HttpResponse<unknown> | undefined {
        return this.responses.get(group, key);
    }

    set(group: string, key: string, response: HttpResponse<unknown>, ttlMs?: number): void {
        this.responses.set(group, key, response, ttlMs);
    }

    pending(key: string): Observable<HttpEvent<unknown>> | undefined {
        return this.inFlight.get(key);
    }

    track(key: string, request$: Observable<HttpEvent<unknown>>): void {
        this.inFlight.set(key, request$);
    }

    untrack(key: string): void {
        this.inFlight.delete(key);
    }

    clear(): void {
        this.responses.clear();
        this.inFlight.clear();
    }
}
