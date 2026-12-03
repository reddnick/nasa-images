import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';

import {
    ApiDataResponse,
    ApiErrorResponse,
    ApiValidationFailed,
} from '../../common/openapi/api-responses.decorators.js';

import { AccountService } from './account.service.js';
import type { AuthContext } from './auth-context.js';
import { AuthErrorCode } from './auth.errors.js';
import { ApiSessionRequired, ApiTooManyAttempts } from './auth.openapi.js';
import {
    changePasswordSchema,
    type ChangePasswordInput,
    deleteAccountSchema,
    type DeleteAccountInput,
    signUpSchema,
    type SignUpInput,
} from './auth.schemas.js';
import { CurrentSession } from './current-session.decorator.js';
import { sourceOf } from './request-source.js';
import { SessionCookieJar } from './session-cookie-jar.js';
import { SessionGuard } from './session.guard.js';
import { AccountView } from './views/account.view.js';

@ApiTags('accounts')
@Controller('accounts')
export class AccountsController {
    constructor(
        private readonly accountService: AccountService,
        private readonly jar: SessionCookieJar,
    ) {}

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiOperation({ summary: 'Sign up — creates the account and signs this device in (FR-001–FR-004)' })
    @ApiDataResponse(AccountView, { status: HttpStatus.CREATED, description: 'Created; the session cookie is set.' })
    @ApiValidationFailed()
    @ApiErrorResponse(
        HttpStatus.UNPROCESSABLE_ENTITY,
        [AuthErrorCode.PasswordTooCommon],
        'The password is one of the most common.',
    )
    @ApiErrorResponse(HttpStatus.CONFLICT, [AuthErrorCode.SignUpRefused], 'Generic refusal (FR-004).')
    @ApiTooManyAttempts()
    async signUp(
        @Body({ schema: signUpSchema }) body: SignUpInput,
        @Req() request: Request,
        @Res({ passthrough: true }) response: Response,
    ): Promise<AccountView> {
        const started = await this.accountService.signUp(body, sourceOf(request), this.jar.read(request));
        this.jar.set(response, started.cookieValue);
        return AccountView.from(started.account);
    }

    @Get('me')
    @UseGuards(SessionGuard)
    @ApiOperation({ summary: 'The account this device is signed in to (FR-009)' })
    @ApiDataResponse(AccountView)
    @ApiSessionRequired()
    me(@CurrentSession() session: AuthContext): AccountView {
        return AccountView.from(this.accountService.me(session));
    }

    @Put('me/password')
    @UseGuards(SessionGuard)
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({ summary: 'Change the password; every other session ends (FR-015)' })
    @ApiNoContentResponse({ description: 'Changed.' })
    @ApiValidationFailed()
    @ApiErrorResponse(
        HttpStatus.UNPROCESSABLE_ENTITY,
        [AuthErrorCode.PasswordTooCommon],
        'The new password is one of the most common.',
    )
    @ApiErrorResponse(HttpStatus.FORBIDDEN, [AuthErrorCode.WrongPassword], 'The current password is wrong.')
    @ApiTooManyAttempts()
    @ApiSessionRequired()
    async changePassword(
        @CurrentSession() session: AuthContext,
        @Body({ schema: changePasswordSchema }) body: ChangePasswordInput,
    ): Promise<void> {
        await this.accountService.changePassword(session, body);
    }

    @Delete('me')
    @UseGuards(SessionGuard)
    @HttpCode(HttpStatus.NO_CONTENT)
    @ApiOperation({
        summary:
            'Delete the account, confirmed by the password or — forgot your password? — the email (FR-016, FR-017)',
    })
    @ApiNoContentResponse({ description: 'Deleted; the session cookie is cleared.' })
    @ApiValidationFailed()
    @ApiErrorResponse(
        HttpStatus.FORBIDDEN,
        [AuthErrorCode.WrongPassword, AuthErrorCode.EmailMismatch],
        "The password is wrong, or the email is not the account's.",
    )
    @ApiTooManyAttempts()
    @ApiSessionRequired()
    async delete(
        @CurrentSession() session: AuthContext,
        @Body({ schema: deleteAccountSchema }) body: DeleteAccountInput,
        @Res({ passthrough: true }) response: Response,
    ): Promise<void> {
        await this.accountService.deleteAccount(session, body);
        this.jar.clear(response);
    }
}
