import { randomUUID } from 'node:crypto';

import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import { newSource } from './test-app.js';

export const COOKIE_NAME = '__Host-session';
export const PASSWORD = 'correct horse battery';

/** A unique email per test, so no test sees another's account. */
export function newEmail(): string {
    return `${randomUUID()}@example.com`;
}

/** The raw `Set-Cookie` line for the session cookie, if the response set one. */
export function sessionSetCookie(res: request.Response): string | undefined {
    const header: unknown = res.headers['set-cookie'];
    const lines = Array.isArray(header) ? header.filter((line): line is string => typeof line === 'string') : [];
    return lines.find(line => line.startsWith(`${COOKIE_NAME}=`));
}

/** `__Host-session=<value>` ready for a `Cookie` header, or fails the test. */
export function sessionCookie(res: request.Response): string {
    const line = sessionSetCookie(res);
    const pair = line?.split(';')[0];
    if (!pair || pair === `${COOKIE_NAME}=`) throw new Error(`no session cookie set (status ${res.status})`);
    return pair;
}

export interface Client {
    readonly source: string;
    signUp(email: string, password?: string): request.Test;
    signIn(email: string, password?: string): request.Test;
    me(cookie?: string): request.Test;
}

/** One device/source talking to the API: its own `X-Forwarded-For`. */
export function clientOf(app: NestExpressApplication, source = newSource()): Client {
    const server = app.getHttpServer();
    return {
        source,
        signUp: (email, password = PASSWORD) =>
            request(server).post('/api/v1/accounts').set('X-Forwarded-For', source).send({ email, password }),
        signIn: (email, password = PASSWORD) =>
            request(server).post('/api/v1/sessions').set('X-Forwarded-For', source).send({ email, password }),
        me: cookie => {
            const req = request(server).get('/api/v1/accounts/me').set('X-Forwarded-For', source);
            return cookie ? req.set('Cookie', cookie) : req;
        },
    };
}
