import { applyDecorators, HttpStatus } from '@nestjs/common';
import { ApiOkResponse, ApiOperation } from '@nestjs/swagger';

import { CommonErrorCode } from '../../common/errors/error-codes.js';
import { ApiErrorResponse } from '../../common/openapi/api-responses.decorators.js';

import { ImageAssetsErrorCode } from './image-assets.errors.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif'] as const;

/** Swagger of `GET /image-assets/:nasaId/:fileName` — the API's one binary answer and every error it can give. */
export function ApiImageAsset(): MethodDecorator {
    return applyDecorators(
        ApiOperation({
            summary: 'One NASA image, same-origin, to save for offline use (platform/pwa FR-011, ADR-0012)',
            description:
                'Fetches `https://images-assets.nasa.gov/image/<nasaId>/<fileName>` — never another host, no ' +
                'redirects — and answers its bytes without the `{ data }` envelope. Errors keep the error envelope.',
        }),
        ApiOkResponse({
            description:
                'The image bytes, typed `image/jpeg`, `image/png` or `image/gif`, with `Content-Length` and ' +
                '`Cache-Control: public, max-age=86400, immutable`.',
            // Per type, not `@ApiProduces`: that would type every error response as an image too.
            content: Object.fromEntries(
                IMAGE_TYPES.map(type => [type, { schema: { type: 'string', format: 'binary' } }]),
            ),
        }),
        ApiErrorResponse(
            HttpStatus.UNPROCESSABLE_ENTITY,
            [CommonErrorCode.ValidationFailed],
            'The NASA id or the file name fails its schema; `details` lists `{ path, message }` per field.',
        ),
        ApiErrorResponse(HttpStatus.NOT_FOUND, [ImageAssetsErrorCode.NotFound], 'NASA has no such asset (403 or 404).'),
        ApiErrorResponse(
            HttpStatus.PAYLOAD_TOO_LARGE,
            [ImageAssetsErrorCode.TooLarge],
            'The image is over `IMAGE_ASSETS_MAX_BYTES` (20 MB).',
        ),
        ApiErrorResponse(
            HttpStatus.TOO_MANY_REQUESTS,
            [ImageAssetsErrorCode.TooManyRequests, ImageAssetsErrorCode.TooManyInFlight],
            '`image-assets.too-many-requests`: this source IP saved more than `IMAGE_ASSETS_PER_MINUTE` (120) images ' +
                'in a minute. `image-assets.too-many-in-flight`: this IP already has `IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP` ' +
                '(4) images being fetched, or all sources together `IMAGE_ASSETS_MAX_IN_FLIGHT` (16); retry in 2 s. ' +
                'Both carry `Retry-After` and `details.retryAfterSeconds`.',
        ),
        ApiErrorResponse(
            HttpStatus.BAD_GATEWAY,
            [ImageAssetsErrorCode.UpstreamFailed],
            "NASA answered 5xx or another non-200, a redirect, a type that is not the extension's image type, or an " +
                'empty or broken body.',
        ),
        ApiErrorResponse(
            HttpStatus.GATEWAY_TIMEOUT,
            [ImageAssetsErrorCode.UpstreamTimeout],
            'NASA sent no complete answer within `IMAGE_ASSETS_TIMEOUT_MS` (15 s).',
        ),
    );
}
