import { isIP } from 'node:net';

import { Logger } from '@nestjs/common';
import type { Request, RequestHandler } from 'express';

import type { Clock } from '../clock/clock.js';

import { EDGE_SIGNATURE_HEADER, verifyEdgeSignature } from './edge-signature.js';

/** A fallback is reported at most once per reason in this long (review of chore/deploy, HIGH 4). */
const WARN_INTERVAL_MS = 10 * 60_000;

export interface EdgeClientIpOptions {
    /** The header the edge names the visitor's address in (Netlify: `x-nf-client-connection-ip`). */
    readonly header: string;
    /** The secret Netlify signs its proxied requests with (`EDGE_SIGNATURE_SECRET`). */
    readonly secret: string;
    readonly clock: Clock;
    /** Requests expected to come straight to the API (Render's health check): no warning when they fall back. */
    readonly isQuiet?: (req: Request) => boolean;
}

/**
 * `CLIENT_IP_HEADER` (deploy 2026-12-06): behind Netlify forwarding `/api/*` to Render, the visitor's
 * address is neither the socket nor a fixed position in `X-Forwarded-For`; Netlify names it in
 * `x-nf-client-connection-ip`. This middleware makes that address `req.ip` — so the general throttle,
 * the sign-in limits and the image proxy (all keyed on `req.ip`) see the visitor — but only on a
 * request Netlify signed (`X-Nf-Sign`, review of chore/deploy, HIGH 3): the Render URL is public, and
 * a direct call could set the header to anything. Otherwise, or when the header does not hold one
 * IPv4/IPv6 address, `req.ip` stays as `TRUST_PROXY` computes it, and the fallback is logged (HIGH 4)
 * — rate-limited, with the header's name and the reason, never an address.
 */
export function clientIpFromEdge(options: EdgeClientIpOptions): RequestHandler {
    const name = options.header.toLowerCase();
    const logger = new Logger('ClientIp');
    const lastWarnedAt = new Map<string, number>();
    const warn = (reason: string): void => {
        const now = options.clock.now().getTime();
        const last = lastWarnedAt.get(reason);
        if (last !== undefined && now - last < WARN_INTERVAL_MS) return;
        lastWarnedAt.set(reason, now);
        logger.warn(
            `Per-IP limits fall back to TRUST_PROXY instead of ${name}: ${reason}. ` +
                'Expected only for calls that bypass Netlify; if every request says so, check the signed proxy rule.',
        );
    };

    return (req, _res, next) => {
        const sign = req.headers[EDGE_SIGNATURE_HEADER];
        const check = verifyEdgeSignature(
            typeof sign === 'string' ? sign : undefined,
            options.secret,
            options.clock.now().getTime(),
        );
        const value = req.headers[name];
        const address = typeof value === 'string' ? value.trim() : '';
        if (check.isValid && isIP(address) !== 0) {
            // Shadows Express's `ip` getter for this request only.
            Object.defineProperty(req, 'ip', { value: address, configurable: true, enumerable: true });
        } else if (options.isQuiet?.(req) !== true) {
            warn(check.isValid ? `no usable address in ${name}` : `no valid Netlify signature (${check.reason})`);
        }
        next();
    };
}
