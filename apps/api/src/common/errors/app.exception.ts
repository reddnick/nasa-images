import { HttpException, HttpStatus } from '@nestjs/common';

export interface AppExceptionOptions {
    /** Machine-readable detail for the client: per-field issues, a retry delay … */
    readonly details?: unknown;
    /** Response headers that belong to the error (`Retry-After`). */
    readonly headers?: Readonly<Record<string, string>>;
}

/**
 * The only exception the API throws on purpose. The global filter turns it
 * into `{ error: { code, message, details? } }` with its status.
 */
export class AppException extends HttpException {
    readonly code: string;
    readonly details: unknown;
    readonly headers: Readonly<Record<string, string>>;

    constructor(status: HttpStatus, code: string, message: string, options: AppExceptionOptions = {}) {
        super({ code, message }, status);
        this.code = code;
        this.details = options.details;
        this.headers = options.headers ?? {};
    }
}
