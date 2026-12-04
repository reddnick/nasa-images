import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';

import { AppException } from '../errors/app.exception.js';
import { CommonErrorCode } from '../errors/error-codes.js';
import { LogSafeError } from '../errors/log-safe.error.js';

interface ErrorEnvelope {
    readonly error: { readonly code: string; readonly message: string; readonly details?: unknown };
}

interface Outcome {
    readonly status: number;
    readonly body: ErrorEnvelope;
    readonly headers: Readonly<Record<string, string>>;
}

/** The subset of an HTTP response the filter writes to (Express-compatible). */
interface ErrorResponse {
    readonly headersSent: boolean;
    status(code: number): ErrorResponse;
    json(body: unknown): unknown;
    setHeader(name: string, value: string): unknown;
}

const GENERIC_BY_STATUS: Readonly<Record<number, { code: CommonErrorCode; message: string }>> = {
    400: { code: CommonErrorCode.BadRequest, message: 'Bad request.' },
    401: { code: CommonErrorCode.Unauthorized, message: 'Not signed in.' },
    403: { code: CommonErrorCode.Forbidden, message: 'Forbidden.' },
    404: { code: CommonErrorCode.NotFound, message: 'Not found.' },
    405: { code: CommonErrorCode.MethodNotAllowed, message: 'Method not allowed.' },
    413: { code: CommonErrorCode.PayloadTooLarge, message: 'The request body is too large.' },
    415: { code: CommonErrorCode.UnsupportedMediaType, message: 'Unsupported media type.' },
    429: { code: CommonErrorCode.TooManyRequests, message: 'Too many requests.' },
};

const INTERNAL: Outcome = {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: { error: { code: CommonErrorCode.Internal, message: 'Something went wrong.' } },
    headers: {},
};

/**
 * Every error leaves the API as `{ error: { code, message, details? } }`.
 * Unexpected errors are logged by class, code and stack frames only: driver
 * messages embed query parameters (emails, hashes), which must never reach a
 * log (auth/accounts FR-024) or a response. A `LogSafeError` — our own,
 * whose message names only code facts — is logged with its message too.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
    private readonly logger = new Logger(GlobalExceptionFilter.name);

    catch(exception: unknown, host: ArgumentsHost): void {
        const res = host.switchToHttp().getResponse<ErrorResponse>();
        const outcome = this.toOutcome(exception);
        if (res.headersSent) return;
        for (const [name, value] of Object.entries(outcome.headers)) res.setHeader(name, value);
        res.status(outcome.status).json(outcome.body);
    }

    private toOutcome(exception: unknown): Outcome {
        if (exception instanceof AppException) {
            const error =
                exception.details === undefined
                    ? { code: exception.code, message: exception.message }
                    : { code: exception.code, message: exception.message, details: exception.details };
            return { status: exception.getStatus(), body: { error }, headers: exception.headers };
        }
        const status = exception instanceof HttpException ? exception.getStatus() : clientErrorStatus(exception);
        if (status !== undefined && status < 500) {
            const generic = GENERIC_BY_STATUS[status] ?? { code: CommonErrorCode.Http, message: 'Request failed.' };
            return { status, body: { error: generic }, headers: {} };
        }
        this.logger.error(describe(exception));
        return INTERNAL;
    }
}

/** A 4xx `status` carried by http-errors style errors (body-parser, raw-body). */
function clientErrorStatus(exception: unknown): number | undefined {
    if (typeof exception !== 'object' || exception === null || !('status' in exception)) return undefined;
    const { status } = exception;
    return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

function describe(exception: unknown): string {
    if (!(exception instanceof Error)) return `Unexpected non-error thrown: ${typeof exception}`;
    const code = 'code' in exception && typeof exception.code === 'string' ? ` (${exception.code})` : '';
    const frames = (exception.stack ?? '')
        .split('\n')
        .filter(line => line.trimStart().startsWith('at '))
        .join('\n');
    const message = exception instanceof LogSafeError ? `: ${exception.message}` : '';
    return `${exception.name}${code}${message}\n${frames}`;
}
