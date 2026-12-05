import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiExtraModels, ApiResponse, getSchemaPath, type OpenAPIObject } from '@nestjs/swagger';
import * as z from 'zod/mini';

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

/**
 * Documents a `{ data: <schema> }` success response from a Zod schema — the
 * shared wire schemas of `@nasa-search/contracts` are the outbound shape
 * itself, so no view class repeats them (converted by `zodMiniSchemaConverter`).
 */
export function ApiDataSchemaResponse(
    schema: z.core.$ZodType,
    options: { readonly status?: HttpStatus; readonly description?: string } = {},
): MethodDecorator & ClassDecorator {
    return ApiResponse({
        status: options.status ?? HttpStatus.OK,
        description: options.description ?? 'Success.',
        standardSchema: z.strictObject({ data: schema }),
    });
}

/** The `{ error: { code, message, details? } }` schema with the codes it can carry. */
function errorSchema(codes: readonly string[]): Record<string, unknown> {
    return {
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
    };
}

const THROTTLE_DESCRIPTION =
    'The general throttle (FR-011): too many requests from this source IP this minute; `Retry-After` and `details.retryAfterSeconds` say when to try again.';

interface DocumentedResponse {
    description?: string;
    content?: {
        'application/json'?: { schema?: { properties?: { error?: { properties?: { code?: { enum?: string[] } } } } } };
    };
}

/**
 * The general throttle answers every route, so every operation documents its
 * 429 — added to the built document rather than to each controller, so a new
 * route cannot forget it. A route with its own 429 (an attempt limit) keeps
 * it and gains the throttle's code in the same entry.
 */
export function withThrottleResponses(document: OpenAPIObject): OpenAPIObject {
    for (const pathItem of Object.values(document.paths)) {
        for (const operation of Object.values(pathItem) as unknown[]) {
            if (typeof operation !== 'object' || operation === null || !('responses' in operation)) continue;
            const responses = operation.responses as Record<string, DocumentedResponse>;
            const existing = responses['429'];
            const codes = existing?.content?.['application/json']?.schema?.properties?.error?.properties?.code?.enum;
            if (existing && codes) {
                if (!codes.includes(CommonErrorCode.TooManyRequests)) codes.push(CommonErrorCode.TooManyRequests);
                existing.description = `${existing.description ?? ''} Or ${THROTTLE_DESCRIPTION.charAt(0).toLowerCase()}${THROTTLE_DESCRIPTION.slice(1)}`;
            } else {
                responses['429'] = {
                    description: THROTTLE_DESCRIPTION,
                    content: { 'application/json': { schema: errorSchema([CommonErrorCode.TooManyRequests]) } },
                };
            }
        }
    }
    return document;
}

/** Documents an `{ error: { code, message, details? } }` response with the codes it can carry. */
export function ApiErrorResponse(
    status: HttpStatus,
    codes: readonly string[],
    description: string,
): MethodDecorator & ClassDecorator {
    return ApiResponse({ status, description, schema: errorSchema(codes) });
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
            'The request fails its schema or a rule — including a JSON body that is not an object; `details` lists `{ path, message }` per field.',
        ),
        ApiErrorResponse(
            HttpStatus.BAD_REQUEST,
            [CommonErrorCode.BadRequest],
            'The body cannot be parsed as JSON (malformed or truncated). Valid JSON of the wrong shape — not an object — is a 422.',
        ),
        ApiErrorResponse(
            HttpStatus.UNSUPPORTED_MEDIA_TYPE,
            [CommonErrorCode.UnsupportedMediaType],
            'The body is not `application/json`; only JSON bodies are accepted.',
        ),
    );
}

/**
 * A route that validates only its query or params documents its 422 alone:
 * it takes no body, so the 400 and 415 of a body do not apply (sync pull).
 */
export function ApiQueryValidationFailed(...domainCodes: readonly string[]): MethodDecorator & ClassDecorator {
    return ApiErrorResponse(
        HttpStatus.UNPROCESSABLE_ENTITY,
        [CommonErrorCode.ValidationFailed, ...domainCodes],
        'The query fails its schema; `details` lists `{ path, message }` per field.',
    );
}
