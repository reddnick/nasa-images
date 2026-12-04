import { HttpStatus } from '@nestjs/common';

import { AppException } from '../../common/errors/app.exception.js';

/** Sync's own stable reasons (plan § Error codes); 401s are auth's, 422 `validation.failed` is common. */
export const SyncErrorCode = {
    PolygonImageChanged: 'sync.polygon-image-changed',
    ClientOutdated: 'sync.client-outdated',
    ServerOutdated: 'sync.server-outdated',
    CursorAhead: 'sync.cursor-ahead',
} as const;
export type SyncErrorCode = (typeof SyncErrorCode)[keyof typeof SyncErrorCode];

export const SyncErrors = {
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
} as const;
