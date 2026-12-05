import { type CallHandler, StreamableFile } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { firstValueFrom, of } from 'rxjs';

import { ResponseInterceptor } from './response.interceptor.js';

/** The interceptor reads nothing from the context. */
const CONTEXT = new ExecutionContextHost([{}, {}]);

function handlerOf(body: unknown): CallHandler {
    return { handle: () => of(body) };
}

describe('ResponseInterceptor', () => {
    const interceptor = new ResponseInterceptor();

    it('wraps a JSON result in { data }', async () => {
        const result = await firstValueFrom(interceptor.intercept(CONTEXT, handlerOf({ status: 'ok' })));

        expect(result).toEqual({ data: { status: 'ok' } });
    });

    it('leaves a handler with no result (204) empty', async () => {
        const result = await firstValueFrom(interceptor.intercept(CONTEXT, handlerOf(undefined)));

        expect(result).toBeUndefined();
    });

    it('platform/pwa plan «API contract › Response envelope»: passes a StreamableFile through unwrapped', async () => {
        const file = new StreamableFile(new Uint8Array([1, 2, 3]), { type: 'image/png' });

        const result = await firstValueFrom(interceptor.intercept(CONTEXT, handlerOf(file)));

        expect(result).toBe(file);
    });
});
