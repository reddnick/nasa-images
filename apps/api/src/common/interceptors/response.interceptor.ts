import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common';
import { map, Observable } from 'rxjs';

/** A body the interceptor leaves as it is: none (204), or a binary answer the adapter streams. */
function isUnwrapped(body: unknown): boolean {
    return body === undefined || body instanceof StreamableFile;
}

/**
 * Wraps every JSON handler result in `{ data }`. A handler with no result
 * (204) stays empty, and a `StreamableFile` — the image proxy's bytes, the
 * API's one binary route (platform/pwa plan «API contract › Response
 * envelope») — passes through unwrapped. Errors keep the error envelope of
 * `GlobalExceptionFilter`.
 */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
    intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
        return next.handle().pipe(map((body: unknown) => (isUnwrapped(body) ? body : { data: body })));
    }
}
