import { HttpStatus } from '@nestjs/common';

import { AppException } from '../../common/errors/app.exception.js';

import { IN_FLIGHT_RETRY_AFTER_SECONDS } from './image-assets.constants.js';

/** The image proxy's own stable reasons (platform/pwa plan «API contract»); 422 `validation.failed` is common. */
export const ImageAssetsErrorCode = {
    NotFound: 'image-assets.not-found',
    TooLarge: 'image-assets.too-large',
    TooManyRequests: 'image-assets.too-many-requests',
    TooManyInFlight: 'image-assets.too-many-in-flight',
    UpstreamFailed: 'image-assets.upstream-failed',
    UpstreamTimeout: 'image-assets.upstream-timeout',
} as const;
export type ImageAssetsErrorCode = (typeof ImageAssetsErrorCode)[keyof typeof ImageAssetsErrorCode];

export const ImageAssetsErrors = {
    // NASA answered 403 or 404 (S3 answers 403 for a missing key).
    notFound: (): AppException =>
        new AppException(HttpStatus.NOT_FOUND, ImageAssetsErrorCode.NotFound, 'No such NASA image asset.'),
    // The image is over IMAGE_ASSETS_MAX_BYTES.
    tooLarge: (): AppException =>
        new AppException(
            HttpStatus.PAYLOAD_TOO_LARGE,
            ImageAssetsErrorCode.TooLarge,
            'The image is too large to save.',
        ),
    // This source IP saved more than IMAGE_ASSETS_PER_MINUTE images this minute — wait, then retry.
    tooManyRequests: (retryAfterMs: number): AppException => {
        const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
        return new AppException(
            HttpStatus.TOO_MANY_REQUESTS,
            ImageAssetsErrorCode.TooManyRequests,
            `Too many images saved. Try again in ${retryAfterSeconds} s.`,
            { details: { retryAfterSeconds }, headers: { 'Retry-After': String(retryAfterSeconds) } },
        );
    },
    // This source IP, or every source together, has the most image fetches in flight already — retry in a moment
    // (review of feat/platform-pwa, 2026-12-05).
    tooManyInFlight: (): AppException =>
        new AppException(
            HttpStatus.TOO_MANY_REQUESTS,
            ImageAssetsErrorCode.TooManyInFlight,
            `Too many images being saved at once. Try again in ${IN_FLIGHT_RETRY_AFTER_SECONDS} s.`,
            {
                details: { retryAfterSeconds: IN_FLIGHT_RETRY_AFTER_SECONDS },
                headers: { 'Retry-After': String(IN_FLIGHT_RETRY_AFTER_SECONDS) },
            },
        ),
    // NASA answered 5xx, a redirect, a type that is not an allowed image, or a broken body.
    upstreamFailed: (): AppException =>
        new AppException(HttpStatus.BAD_GATEWAY, ImageAssetsErrorCode.UpstreamFailed, 'NASA did not send the image.'),
    // No complete answer within IMAGE_ASSETS_TIMEOUT_MS.
    upstreamTimeout: (): AppException =>
        new AppException(
            HttpStatus.GATEWAY_TIMEOUT,
            ImageAssetsErrorCode.UpstreamTimeout,
            'NASA did not send the image in time.',
        ),
} as const;
