import type { Request } from 'express';

/**
 * The source address the per-source limits of FR-011 key on: `req.ip`,
 * which honours `X-Forwarded-For` only for the trusted hops (`TRUST_PROXY`).
 */
export function sourceOf(request: Request): string {
    return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}
