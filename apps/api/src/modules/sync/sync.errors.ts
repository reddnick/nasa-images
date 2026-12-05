import type { PushPath } from '@nasa-search/contracts';
import { HttpStatus } from '@nestjs/common';

import { AppException } from '../../common/errors/app.exception.js';
import { CommonErrorCode } from '../../common/errors/error-codes.js';

/** Sync's own stable reasons (plan § Error codes); 401s are auth's, 422 `validation.failed` is common. */
export const SyncErrorCode = {
    PolygonImageChanged: 'sync.polygon-image-changed',
    ClientOutdated: 'sync.client-outdated',
    ServerOutdated: 'sync.server-outdated',
    CursorAhead: 'sync.cursor-ahead',
    TooManyPushes: 'sync.too-many-pushes',
} as const;
export type SyncErrorCode = (typeof SyncErrorCode)[keyof typeof SyncErrorCode];

export const SyncErrors = {
    // FR-026 (owner 2026-12-05, QA re-test 2): changes made, rebased onto the server's clock, more than a day
    // ahead of it — a 422 like the shape's own, with the path of each.
    timesAhead: (paths: readonly PushPath[]): AppException =>
        new AppException(
            HttpStatus.UNPROCESSABLE_ENTITY,
            CommonErrorCode.ValidationFailed,
            'The request is not valid.',
            {
                details: paths.map(path => ({
                    path: path.join('.'),
                    message: "A change may be at most one day ahead of the server's clock once rebased onto it",
                })),
            },
        ),
    // FR-026: a polygon never changes image; the change at `index` claims it does.
    polygonImageChanged: (index: number): AppException =>
        new AppException(
            HttpStatus.UNPROCESSABLE_ENTITY,
            SyncErrorCode.PolygonImageChanged,
            'A polygon cannot move to another image.',
            {
                details: [
                    {
                        path: `changes.${index}.polygon.imageId`,
                        message: 'The polygon belongs to another image in this account.',
                    },
                ],
            },
        ),
    // FR-026: the device speaks a data version the server no longer answers in — reload.
    clientOutdated: (serverVersion: number): AppException =>
        new AppException(
            HttpStatus.CONFLICT,
            SyncErrorCode.ClientOutdated,
            'This version of the app is too old to sync. Reload the app.',
            { details: { serverVersion } },
        ),
    // FR-026: the device is newer than the server (a rollout in progress) — retry later.
    serverOutdated: (): AppException =>
        new AppException(
            HttpStatus.CONFLICT,
            SyncErrorCode.ServerOutdated,
            'The server does not speak this data version yet. Try again later.',
        ),
    // FR-009: the device has seen changes the account does not hold (a restored backup) — pull from 0.
    cursorAhead: (): AppException =>
        new AppException(
            HttpStatus.CONFLICT,
            SyncErrorCode.CursorAhead,
            'The account holds fewer changes than this device has seen. Pull everything again.',
        ),
    // Security review of the API half, 2026-12-04: the account pushed more than its limit this minute — wait, then retry.
    tooManyPushes: (retryAfterMs: number): AppException => {
        const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
        return new AppException(
            HttpStatus.TOO_MANY_REQUESTS,
            SyncErrorCode.TooManyPushes,
            `Too many sync requests. Try again in ${retryAfterSeconds} s.`,
            { details: { retryAfterSeconds }, headers: { 'Retry-After': String(retryAfterSeconds) } },
        );
    },
} as const;
