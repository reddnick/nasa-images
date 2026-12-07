import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { filter, finalize, of, ReplaySubject, share, tap, timer } from 'rxjs';

import { HttpResponseCache } from './http-cache';
import { CACHE_POLICY } from './http-context.tokens';

/**
 * Serves GETs that carry a `CACHE_POLICY` from memory (FR-014) and merges
 * identical requests that are still in flight into one network call
 * (FR-015). Everything else passes straight through. Errors are never
 * cached, nor an answer the policy's `isValid` refuses; the in-flight entry is dropped on completion, error or when the
 * last subscriber abandons it — one tick later, so a `switchMap` that
 * drops a phrase and re-requests the same phrase in the same turn (clear,
 * retype) joins the request instead of aborting and repeating it (QA bug,
 * 2026-12-03). A phrase really abandoned is aborted on the next tick.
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
        tap(response => {
            if (policy.isValid === undefined || policy.isValid(response.body)) {
                cache.set(policy.group, key, response, policy.ttlMs);
            }
        }),
        finalize(() => cache.untrack(key)),
        share({
            connector: () => new ReplaySubject<HttpResponse<unknown>>(1),
            resetOnError: true,
            resetOnComplete: true,
            resetOnRefCountZero: () => timer(0),
        }),
    );
    cache.track(key, shared);
    return shared;
};
