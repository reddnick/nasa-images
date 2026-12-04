import { createHash, randomUUID } from 'node:crypto';

import { Logger } from '@nestjs/common';

import {
    issueSessionToken,
    parseSessionCookie,
    readCookie,
    sessionCookieName,
    sessionCookieOptions,
} from './session-cookie.js';

describe('session cookie', () => {
    const accountId = randomUUID();

    it('FR-020: issues a 256-bit random token bound to the account, and stores only its hash', () => {
        const issued = issueSessionToken(accountId);
        const [id, token] = issued.cookieValue.split('.');

        expect(id).toBe(accountId);
        expect(token).toMatch(/^[\w-]{43}$/);
        expect(issued.tokenHash).toBe(
            createHash('sha256')
                .update(token ?? '')
                .digest('hex'),
        );
        expect(issued.tokenHash).not.toContain(token);
        expect(issueSessionToken(accountId).cookieValue).not.toBe(issued.cookieValue);
    });

    it('reads back the account id and the token hash from a cookie value', () => {
        const issued = issueSessionToken(accountId);

        expect(parseSessionCookie(issued.cookieValue)).toEqual({ accountId, tokenHash: issued.tokenHash });
    });

    it.each([
        undefined,
        '',
        'no-dot',
        `${accountId}.`,
        `not-a-uuid.${'a'.repeat(43)}`,
        `${accountId}.short`,
        `${accountId}.${'a'.repeat(43)}.extra`,
        `${accountId}.${'!'.repeat(43)}`,
    ])('treats the malformed value %j as no session', value => {
        expect(parseSessionCookie(value)).toBeNull();
    });

    it('review: a malformed cookie is noted at debug level without its value; a missing one is not', () => {
        const debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
        try {
            parseSessionCookie(undefined);
            expect(debug).not.toHaveBeenCalled();

            parseSessionCookie(`${accountId}.not-a-token`);

            expect(debug).toHaveBeenCalledTimes(1);
            expect(debug.mock.calls.flat().join(' ')).not.toContain('not-a-token');
            expect(debug.mock.calls.flat().join(' ')).not.toContain(accountId);
        } finally {
            debug.mockRestore();
        }
    });

    it('finds one cookie among several in a Cookie header', () => {
        expect(readCookie('a=1; __Host-session=abc.def; b=2', '__Host-session')).toBe('abc.def');
        expect(readCookie('a=1;b=2', 'b')).toBe('2');
        expect(readCookie('a=1', '__Host-session')).toBeUndefined();
        expect(readCookie(undefined, '__Host-session')).toBeUndefined();
        expect(readCookie('x=%zz', 'x')).toBeUndefined();
    });

    it('FR-020: the cookie is HttpOnly, SameSite=Strict, host-only, and Secure with the __Host- prefix', () => {
        expect(sessionCookieName(true)).toBe('__Host-session');
        expect(sessionCookieOptions(true)).toEqual({
            httpOnly: true,
            secure: true,
            sameSite: 'strict',
            path: '/',
            maxAge: 90 * 24 * 60 * 60 * 1000,
        });
    });

    it('drops Secure and the __Host- prefix only when configured for plain-HTTP local runs', () => {
        expect(sessionCookieName(false)).toBe('session');
        expect(sessionCookieOptions(false)).toMatchObject({ httpOnly: true, secure: false, sameSite: 'strict' });
    });
});
