import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import * as z from 'zod/mini';

import { createAppError } from '../error/app-error';

import { describeError } from './describe-error';

describe('describeError (safe cause for logs)', () => {
    it('FR-018: an HTTP failure keeps status, path and API code — never the body text or the query', () => {
        const cause = new HttpErrorResponse({
            status: 401,
            statusText: 'Unauthorized',
            url: 'https://app.test/api/v1/sessions?email=ann@example.com',
            headers: new HttpHeaders({ 'retry-after': '3' }),
            error: { error: { code: 'auth.invalid-credentials', message: 'secret server text ann@example.com' } },
        });
        const described = describeError(cause);
        expect(described).toEqual({
            kind: 'HttpErrorResponse',
            status: 401,
            statusText: 'Unauthorized',
            path: '/api/v1/sessions',
            apiCode: 'auth.invalid-credentials',
        });
        expect(JSON.stringify(described)).not.toContain('ann@example.com');
    });

    it('a schema failure keeps where and what kind, never the input', () => {
        const parsed = z
            .object({ email: z.string(), createdAt: z.iso.datetime() })
            .safeParse({ email: 42, createdAt: 'ann@example.com' });
        if (parsed.success) throw new Error('expected a failure');
        const described = describeError(parsed.error);
        expect(described).toMatchObject({ kind: 'ZodError' });
        expect(described['issues']).toEqual([
            { path: 'email', code: 'invalid_type' },
            { path: 'createdAt', code: 'invalid_format' },
        ]);
        expect(JSON.stringify(described)).not.toContain('ann@example.com');
    });

    it('an AppError is described by its code, status and API code, and its own cause', () => {
        const cause = new HttpErrorResponse({ status: 503, url: '/api/v1/accounts/me' });
        const described = describeError(createAppError('network.unavailable', { status: 503, cause }));
        expect(described).toEqual({
            kind: 'AppError',
            code: 'network.unavailable',
            status: 503,
            cause: { kind: 'HttpErrorResponse', status: 503, statusText: 'Unknown Error', path: '/api/v1/accounts/me' },
        });
    });

    it('any other Error keeps its name only; anything else its type', () => {
        expect(describeError(new TypeError('ann@example.com is not a function'))).toEqual({ kind: 'TypeError' });
        expect(describeError('boom')).toEqual({ kind: 'string' });
        expect(describeError(undefined)).toEqual({ kind: 'undefined' });
    });
});
