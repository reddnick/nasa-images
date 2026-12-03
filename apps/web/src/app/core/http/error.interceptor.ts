import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { AppError, AppErrorCode, createAppError } from '../error/app-error';

/**
 * Maps every `HttpErrorResponse` to an `AppError` (FR-018). Registered
 * innermost, so the cache and retry interceptors already see `AppError`s
 * and can read `retryable` instead of re-deriving it from status codes.
 */
export const errorInterceptor: HttpInterceptorFn = (request, next) =>
    next(request).pipe(catchError((error: unknown) => throwError(() => toAppErrorFromHttp(error))));

function toAppErrorFromHttp(error: unknown): AppError {
    if (!(error instanceof HttpErrorResponse)) {
        return createAppError('unknown', { cause: error });
    }
    return createAppError(codeForStatus(error.status), { status: error.status, cause: error });
}

function codeForStatus(status: number): AppErrorCode {
    if (status === 0) return 'network.offline';
    if (status === 429 || status >= 500) return 'network.unavailable';
    if (status >= 400) return 'request.rejected';
    return 'unknown';
}
