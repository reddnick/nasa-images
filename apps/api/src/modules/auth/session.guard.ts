import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AppException } from '../../common/errors/app.exception.js';

import { attachAuthContext } from './auth-context.js';
import { SessionCookieJar } from './session-cookie-jar.js';
import { SessionService } from './session.service.js';

/**
 * Lets a request through only with a live session (FR-010) and attaches its
 * account for `@CurrentSession()`. A cookie the request carried and the
 * server refused is cleared in the same response, so the browser stops
 * sending it; a request without one gets no Set-Cookie at all.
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
        const cookie = this.jar.read(request);
        try {
            attachAuthContext(request, await this.sessions.authenticate(cookie));
            return true;
        } catch (error) {
            // Only a cookie the request carried is cleared (FR-020, changed 2026-12-04): a request
            // without one — a cross-site navigation under SameSite=Strict — must not sign the device out.
            const isRefusedCookie = cookie !== undefined && error instanceof AppException;
            if (isRefusedCookie && error.getStatus() === Number(HttpStatus.UNAUTHORIZED)) {
                this.jar.clear(http.getResponse<Response>());
            }
            throw error;
        }
    }
}
