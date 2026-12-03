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

/** Every route that validates input documents its 422. */
export function ApiValidationFailed(): MethodDecorator & ClassDecorator {
    return ApiErrorResponse(
        HttpStatus.UNPROCESSABLE_ENTITY,
        [CommonErrorCode.ValidationFailed],
        'The request fails its schema; `details` lists `{ path, message }` per field.',
    );
}
