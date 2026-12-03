import { HttpInterceptorFn } from '@angular/common/http';
import { retry, throwError, timer } from 'rxjs';

import { isAppError } from '../error/app-error';

import { RETRY_POLICY } from './http-context.tokens';

/**
 * Retries transient failures (FR-017) for requests that carry a
 * `RETRY_POLICY`: one attempt per configured delay, only when the error is
 * an `AppError` marked `retryable` (status 0, 429, 5xx — mapped by the
 * error interceptor, which runs inside this one). Anything else, or the
 * last failure, is rethrown unchanged. Unsubscribing during a wait cancels
 * the pending attempt.
 */
export const retryInterceptor: HttpInterceptorFn = (request, next) => {
    const policy = request.context.get(RETRY_POLICY);
    if (!policy || policy.delaysMs.length === 0) {
        return next(request);
    }

    return next(request).pipe(
        retry({
            count: policy.delaysMs.length,
            delay: (error: unknown, retryCount: number) => {
                const delayMs = policy.delaysMs[retryCount - 1];
                if (delayMs === undefined || !isAppError(error) || !error.retryable) {
                    return throwError(() => error);
                }
                return timer(delayMs);
            },
        }),
    );
};
