import { pullResultSchema, pushResultSchema } from '@nasa-search/contracts';
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { CommonErrorCode } from '../../common/errors/error-codes.js';
import {
    ApiDataSchemaResponse,
    ApiErrorResponse,
    ApiQueryValidationFailed,
    ApiValidationFailed,
} from '../../common/openapi/api-responses.decorators.js';
import { ApiSessionRequired, type AuthContext, CurrentSession, SessionGuard } from '../auth/index.js';

import { SyncErrorCode } from './sync.errors.js';
import { type PullQuery, pullQuerySchema, type PushChanges, pushChangesSchema } from './sync.schemas.js';
import { SyncService } from './sync.service.js';
import { PullView } from './views/pull.view.js';
import { PushResultView } from './views/push-result.view.js';

/**
 * One collection, two routes (plan § API contract). The account is always
 * the session's, never a field of the body (FR-004, SC-007).
 */
@ApiTags('sync')
@Controller('sync/changes')
@UseGuards(SessionGuard)
@ApiSessionRequired()
export class SyncController {
    constructor(private readonly sync: SyncService) {}

    @Post()
    @HttpCode(HttpStatus.OK)
    @ApiOperation({
        summary: 'Push — applies a batch of changes and answers each (FR-008, FR-011, FR-012, FR-014, FR-015, FR-027)',
    })
    @ApiDataSchemaResponse(pushResultSchema, {
        description: 'Every change answered: applied, superseded (with the winning record) or over the quota.',
    })
    @ApiValidationFailed(SyncErrorCode.PolygonImageChanged)
    @ApiErrorResponse(
        HttpStatus.CONFLICT,
        [SyncErrorCode.ClientOutdated, SyncErrorCode.ServerOutdated],
        'The device speaks a data version the server does not answer in: reload, or retry later (FR-026).',
    )
    @ApiErrorResponse(HttpStatus.PAYLOAD_TOO_LARGE, [CommonErrorCode.PayloadTooLarge], 'The body is over 512 kB.')
    @ApiErrorResponse(
        HttpStatus.TOO_MANY_REQUESTS,
        [SyncErrorCode.TooManyPushes],
        'The account pushed more than `SYNC_PUSHES_PER_MINUTE` (60) times in a minute; `Retry-After` and ' +
            '`details.retryAfterSeconds` say when to try again. The device keeps its changes and retries.',
    )
    async push(
        @CurrentSession() session: AuthContext,
        @Body({ schema: pushChangesSchema }) body: PushChanges,
    ): Promise<PushResultView> {
        return PushResultView.from(await this.sync.push(session.account.id, body));
    }

    @Get()
    @ApiOperation({ summary: 'Pull — every record changed after a cursor, in order (FR-003, FR-009, FR-026)' })
    @ApiDataSchemaResponse(pullResultSchema, { description: 'One page of records, the next cursor and the quota.' })
    @ApiQueryValidationFailed()
    @ApiErrorResponse(
        HttpStatus.CONFLICT,
        [SyncErrorCode.ClientOutdated, SyncErrorCode.ServerOutdated, SyncErrorCode.CursorAhead],
        'A data version the server does not answer in (FR-026), or a cursor beyond the account (pull from 0, FR-009).',
    )
    async pull(
        @CurrentSession() session: AuthContext,
        @Query({ schema: pullQuerySchema }) query: PullQuery,
    ): Promise<PullView> {
        return PullView.from(await this.sync.pull(session.account.id, query));
    }
}
