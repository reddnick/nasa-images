import { HttpInterceptorFn } from '@angular/common/http';
import { ErrorHandler, inject } from '@angular/core';
import { throwError } from 'rxjs';

/**
 * Server only (platform/prerender Q3, FR-005): a page is built once for every visitor, so nothing it
 * shows may come from the network. Every request made while a page is built is refused — it never
 * reaches the network or Angular's transfer cache — and reported to the error handler, because the
 * caller may well catch the refusal (the session check would turn it into "unavailable"); the server
 * error handler then fails the build.
 */
export const noNetworkInterceptor: HttpInterceptorFn = request => {
    const refused = new Error(`prerender.network-refused: ${request.method} ${request.urlWithParams}`);
    inject(ErrorHandler).handleError(refused);
    return throwError(() => refused);
};
