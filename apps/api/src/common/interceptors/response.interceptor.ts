import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map, Observable } from 'rxjs';

/** Wraps every handler result in `{ data }`; a handler with no result (204) stays empty. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
    intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
        return next.handle().pipe(map((body: unknown) => (body === undefined ? undefined : { data: body })));
    }
}
