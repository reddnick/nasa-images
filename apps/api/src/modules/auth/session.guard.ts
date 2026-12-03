import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AppException } from '../../common/errors/app.exception.js';

import { attachAuthContext } from './auth-context.js';
import { SessionCookieJar } from './session-cookie-jar.js';
import { SessionService } from './session.service.js';

/**
 * Lets a request through only with a live session (FR-010) and attaches its
 * account for `@CurrentSession()`. A refused cookie is cleared in the same
 * response, so the browser stops sending it.
 */
@Injectable()
export class SessionGuard implements CanActivate {
    constructor(
        private readonly sessions: SessionService,
        private readonly jar: SessionCookieJar,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const http = context.switchToHttp();
        const request = http.getRequest<Request>();
        try {
            attachAuthContext(request, await this.sessions.authenticate(this.jar.read(request)));
            return true;
        } catch (error) {
            if (error instanceof AppException && error.getStatus() === Number(HttpStatus.UNAUTHORIZED)) {
                this.jar.clear(http.getResponse<Response>());
            }
            throw error;
        }
    }
}
