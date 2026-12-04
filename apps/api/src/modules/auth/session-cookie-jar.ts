import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';

import { AppConfig } from '../../config/app.config.js';

import { readCookie, sessionCookieName, sessionCookieOptions } from './session-cookie.js';

/** Reads, sets and clears the session cookie with the configured name and flags (ADR-0007). */
@Injectable()
export class SessionCookieJar {
    private readonly isSecure: boolean;

    constructor(config: AppConfig) {
        this.isSecure = config.isSessionCookieSecure;
    }

    get name(): string {
        return sessionCookieName(this.isSecure);
    }

    read(request: Request): string | undefined {
        return readCookie(request.headers.cookie, this.name);
    }

    set(response: Response, value: string): void {
        response.cookie(this.name, value, sessionCookieOptions(this.isSecure));
    }

    clear(response: Response): void {
        const { maxAge: _maxAge, ...options } = sessionCookieOptions(this.isSecure);
        response.clearCookie(this.name, options);
    }
}
