import { HttpStatus, Logger, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';

import { AppException } from '../errors/app.exception.js';
import { LogSafeError } from '../errors/log-safe.error.js';

import { GlobalExceptionFilter } from './global-exception.filter.js';

interface FakeResponse {
    headersSent: boolean;
    statusCode?: number;
    body?: unknown;
    headers: Record<string, string>;
    status(code: number): FakeResponse;
    json(body: unknown): FakeResponse;
    setHeader(name: string, value: string): void;
}

function fakeResponse(): FakeResponse {
    const res: FakeResponse = {
        headersSent: false,
        headers: {},
        status(code) {
            res.statusCode = code;
            return res;
        },
        json(body) {
            res.body = body;
            return res;
        },
        setHeader(name, value) {
            res.headers[name] = value;
        },
    };
    return res;
}

function run(exception: unknown): FakeResponse {
    const res = fakeResponse();
    new GlobalExceptionFilter().catch(exception, new ExecutionContextHost([{}, res]));
    return res;
}

describe('GlobalExceptionFilter', () => {
    afterEach(() => vi.restoreAllMocks());

    it('turns an AppException into its status, code, message, details and headers', () => {
        const res = run(
            new AppException(HttpStatus.TOO_MANY_REQUESTS, 'auth.too-many-attempts', 'Try again later.', {
                details: { retryAfterSeconds: 4 },
                headers: { 'Retry-After': '4' },
            }),
        );

        expect(res.statusCode).toBe(429);
        expect(res.headers['Retry-After']).toBe('4');
        expect(res.body).toEqual({
            error: { code: 'auth.too-many-attempts', message: 'Try again later.', details: { retryAfterSeconds: 4 } },
        });
    });

    it('omits details when there are none', () => {
        const res = run(new AppException(HttpStatus.CONFLICT, 'x.taken', 'Taken.'));

        expect(res.body).toEqual({ error: { code: 'x.taken', message: 'Taken.' } });
    });

    it('gives framework HTTP errors a stable code and a generic message', () => {
        expect(run(new NotFoundException('Cannot GET /secret-path')).body).toEqual({
            error: { code: 'http.not-found', message: 'Not found.' },
        });
        expect(run(new PayloadTooLargeException()).statusCode).toBe(413);
    });

    it('answers an unexpected error with 500 internal.error and never describes it', () => {
        vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const res = run(new Error('Failed query: insert into accounts params: ann@example.com,hunter22'));

        expect(res.statusCode).toBe(500);
        expect(res.body).toEqual({ error: { code: 'internal.error', message: 'Something went wrong.' } });
    });

    it('FR-024: logs an unexpected error by class, code and frames — never by its message', () => {
        const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const error = Object.assign(new TypeError('params: ann@example.com,hunter22'), { code: 'SQLITE_ERROR' });

        run(error);

        const text = logged.mock.calls.flat().join(' ');
        expect(text).toContain('TypeError');
        expect(text).toContain('SQLITE_ERROR');
        expect(text).not.toContain('ann@example.com');
        expect(text).not.toContain('hunter22');
    });

    it('review of the sync API half: an error whose message is code facts only keeps it in the log', () => {
        const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        class CorruptTable extends LogSafeError {}

        const res = run(new CorruptTable('sync_phrases: a live row without its data'));

        expect(logged.mock.calls.flat().join(' ')).toContain('sync_phrases: a live row without its data');
        expect(res.body).toEqual({ error: { code: 'internal.error', message: 'Something went wrong.' } });
    });

    it('maps a body-parser error (status 400, entity.parse.failed) to http.bad-request', () => {
        const parseError = Object.assign(new SyntaxError('Unexpected token } in JSON'), {
            status: 400,
            type: 'entity.parse.failed',
        });

        const res = run(parseError);

        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual({ error: { code: 'http.bad-request', message: 'Bad request.' } });
    });
});
