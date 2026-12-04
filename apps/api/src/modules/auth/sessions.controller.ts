import { Body, Controller, Delete, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import {
    ApiDataResponse,
    ApiErrorResponse,
    ApiValidationFailed,
} from '../../common/openapi/api-responses.decorators.js';

import type { AuthContext } from './auth-context.js';
import { AuthErrorCode } from './auth.errors.js';
import { ApiSessionRequired, ApiTooManyAttempts } from './auth.openapi.js';
import { signInSchema, type SignInInput } from './auth.schemas.js';
import { CurrentSession } from './current-session.decorator.js';
import { sourceOf } from './request-source.js';
import { SessionCookieJar } from './session-cookie-jar.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';
import { AccountView } from './views/account.view.js';

@ApiTags('sessions')
@Controller('sessions')
export class SessionsController {
    constructor(
        private readonly sessionService: SessionService,
        private readonly jar: SessionCookieJar,
    ) {}

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Sign in — starts a session for this device (FR-007)' })
    @ApiDataResponse(AccountView, { status: HttpStatus.CREATED, description: 'Signed in; the session cookie is set.' })
    @ApiValidationFailed()
    @ApiErrorResponse(
        HttpStatus.UNAUTHORIZED,
        [AuthErrorCode.InvalidCredentials],
        'Unknown email or wrong password — one answer for both (FR-012).',
    )
    @ApiTooManyAttempts()
    async signIn(
        @Body({ schema: signInSchema }) body: SignInInput,
        @Req() request: Request,
        @Res({ passthrough: true }) response: Response,
    ): Promise<AccountView> {
        const started = await this.sessionService.signIn(body, sourceOf(request), this.jar.read(request));
        this.jar.set(response, started.cookieValue);
        return AccountView.from(started.account);
    }

    @Delete('current')
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Sign out this device (FR-010); succeeds without a session too' })
    @ApiNoContentResponse({ description: 'Signed out; the session cookie is cleared.' })
    async signOut(@Req() request: Request, @Res({ passthrough: true }) response: Response): Promise<void> {
        await this.sessionService.signOut(this.jar.read(request));
        this.jar.clear(response);
    }

    @Delete('others')
    @UseGuards(SessionGuard)
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Sign out of all other devices (FR-013)' })
    @ApiNoContentResponse({ description: 'Every other session of the account has ended.' })
    @ApiSessionRequired()
    async signOutOthers(@CurrentSession() session: AuthContext): Promise<void> {
        await this.sessionService.signOutOthers(session);
    }
}
