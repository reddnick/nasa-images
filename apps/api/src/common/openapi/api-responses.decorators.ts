import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath } from '@nestjs/swagger';

import { CommonErrorCode } from '../errors/error-codes.js';

/** Documents a `{ data: <model> }` success response. */
export function ApiDataResponse(
    // Views keep their constructor private (`View.from(entity)`), so `Type<T>`
    // does not fit; Swagger only needs the class itself.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
    model: Function,
    options: { readonly status?: HttpStatus; readonly description?: string } = {},
): MethodDecorator & ClassDecorator {
    return applyDecorators(
        ApiExtraModels(model),
        ApiResponse({
            status: options.status ?? HttpStatus.OK,
            description: options.description ?? 'Success.',
            schema: {
                type: 'object',
                required: ['data'],
                properties: { data: { $ref: getSchemaPath(model) } },
            },
        }),
    );
}

/** Documents an `{ error: { code, message, details? } }` response with the codes it can carry. */
export function ApiErrorResponse(
    status: HttpStatus,
    codes: readonly string[],
    description: string,
): MethodDecorator & ClassDecorator {
    return ApiResponse({
        status,
        description,
        schema: {
            type: 'object',
            required: ['error'],
            properties: {
                error: {
                    type: 'object',
                    required: ['code', 'message'],
                    properties: {
                        code: { type: 'string', enum: [...codes] },
                        message: { type: 'string' },
                        details: {},
                    },
                },
            },
        },
    });
}

/**
 * Every route that takes a body documents what its body can be refused for:
 * its 422 — with the domain's own 422 codes in the same entry, since OpenAPI
 * keeps one response per status — the 400 of a body that is not valid JSON,
 * and the 415 of a body that is not JSON at all (QA 2026-12-04).
 */
export function ApiValidationFailed(...domainCodes: readonly string[]): MethodDecorator & ClassDecorator {
    return applyDecorators(
        ApiErrorResponse(
            HttpStatus.UNPROCESSABLE_ENTITY,
            [CommonErrorCode.ValidationFailed, ...domainCodes],
            'The request fails its schema or a rule; `details` lists `{ path, message }` per field.',
        ),
        ApiErrorResponse(
            HttpStatus.BAD_REQUEST,
            [CommonErrorCode.BadRequest],
            'The body is not valid JSON (malformed or truncated).',
        ),
        ApiErrorResponse(
            HttpStatus.UNSUPPORTED_MEDIA_TYPE,
            [CommonErrorCode.UnsupportedMediaType],
            'The body is not `application/json`; only JSON bodies are accepted.',
        ),
    );
}
