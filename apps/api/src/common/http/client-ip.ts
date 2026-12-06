import { isIP } from 'node:net';

import type { RequestHandler } from 'express';

/**
 * `CLIENT_IP_HEADER` (deploy 2026-12-06): behind an edge proxy that is not
 * the API's last hop — Netlify forwarding `/api/*` to Render, whose own
 * proxies stand between them — the visitor's address is neither the socket
 * nor a fixed position in `X-Forwarded-For`. The edge names it in a header
 * of its own (Netlify: `x-nf-client-connection-ip`); this middleware makes
 * that address `req.ip`, so the general throttle, the sign-in limits and the
 * image proxy (all keyed on `req.ip`) see the visitor, not the proxy.
 *
 * Only one well-formed IPv4 or IPv6 address is taken; anything else leaves
 * `req.ip` as `TRUST_PROXY` computes it. The header is trusted as the
 * deployment's edge sets it: a client that reaches the API directly, past
 * the edge, can choose its own value (HANDOFF → Known issues).
 */
export function clientIpFromHeader(header: string): RequestHandler {
    const name = header.toLowerCase();
    return (req, _res, next) => {
        const value = req.headers[name];
        const address = typeof value === 'string' ? value.trim() : '';
        if (isIP(address) !== 0) {
            // Shadows Express's `ip` getter for this request only.
            Object.defineProperty(req, 'ip', { value: address, configurable: true, enumerable: true });
        }
        next();
    };
}
