import { createHash, randomBytes } from 'node:crypto';

import { Logger } from '@nestjs/common';
import type { CookieOptions } from 'express';

import { SESSION_MAX_TTL_MS } from './auth.constants.js';

const logger = new Logger('SessionCookie');

const TOKEN_BYTES = 32;
const TOKEN_SHAPE = /^[\w-]{43}$/;
const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface IssuedSessionToken {
    /** `<accountId>.<token>` — goes to the browser only, in an HttpOnly cookie. */
    readonly cookieValue: string;
    /** SHA-256 of the token — the only form the server stores (ADR-0007). */
    readonly tokenHash: string;
}

export interface ParsedSessionCookie {
    readonly accountId: string;
    readonly tokenHash: string;
}

function hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}

/**
 * A new 256-bit random session token for the account. The account id rides
 * along so a refused cookie can tell "session expired" from "account no
 * longer exists" without keeping anything about deleted accounts (ADR-0007).
 */
export function issueSessionToken(accountId: string): IssuedSessionToken {
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    return { cookieValue: `${accountId}.${token}`, tokenHash: hashToken(token) };
}

/** `null` for anything that is not a well-formed session cookie value. */
export function parseSessionCookie(value: string | undefined): ParsedSessionCookie | null {
    if (!value) return null;
    const parts = value.split('.');
    const [accountId, token] = parts;
    if (parts.length !== 2 || !accountId || !token || !UUID_SHAPE.test(accountId) || !TOKEN_SHAPE.test(token)) {
        // Treated as no session; the value itself never reaches a log (FR-024).
        logger.debug('Malformed session cookie ignored');
        return null;
    }
    return { accountId, tokenHash: hashToken(token) };
}

/** One cookie's value from a `Cookie` request header. */
export function readCookie(header: string | undefined, name: string): string | undefined {
    if (!header) return undefined;
    for (const pair of header.split(';')) {
        const separator = pair.indexOf('=');
        if (separator < 0 || pair.slice(0, separator).trim() !== name) continue;
        try {
            return decodeURIComponent(pair.slice(separator + 1).trim());
        } catch {
            return undefined;
        }
    }
    return undefined;
}

/** `__Host-` binds the cookie to this host, HTTPS and `Path=/`; it needs `Secure`. */
export function sessionCookieName(isSecure: boolean): string {
    return isSecure ? '__Host-session' : 'session';
}

/**
 * FR-020: not readable by scripts (HttpOnly), never sent by other sites
 * (SameSite=Strict), only over HTTPS when deployed. `Max-Age` is the 90-day
 * ceiling of FR-008; the server enforces the real expiry.
 */
export function sessionCookieOptions(isSecure: boolean): CookieOptions {
    return { httpOnly: true, secure: isSecure, sameSite: 'strict', path: '/', maxAge: SESSION_MAX_TTL_MS };
}
