import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { filter, finalize, of, shareReplay, tap } from 'rxjs';

import { HttpResponseCache } from './http-cache';
import { CACHE_POLICY } from './http-context.tokens';

/**
 * Serves GETs that carry a `CACHE_POLICY` from memory (FR-014) and merges
 * identical requests that are still in flight into one network call
 * (FR-015). Everything else passes straight through. Errors are never
 * cached; the in-flight entry is dropped on completion, error or when the
 * last subscriber abandons it (then the fetch is really aborted).
 */
export const cacheInterceptor: HttpInterceptorFn = (request, next) => {
    const policy = request.context.get(CACHE_POLICY);
    if (!policy || request.method !== 'GET') {
        return next(request);
    }

    const cache = inject(HttpResponseCache);
    const key = request.urlWithParams;

    const hit = cache.get(policy.group, key);
    if (hit) {
        return of(hit);
    }

    const pending = cache.pending(key);
    if (pending) {
        return pending;
    }

    const shared = next(request).pipe(
        filter((event): event is HttpResponse<unknown> => event instanceof HttpResponse),
        tap(response => cache.set(policy.group, key, response, policy.ttlMs)),
        finalize(() => cache.untrack(key)),
        shareReplay({ bufferSize: 1, refCount: true }),
    );
    cache.track(key, shared);
    return shared;
};
