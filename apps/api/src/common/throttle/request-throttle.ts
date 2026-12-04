import { HttpStatus } from '@nestjs/common';
import type { Request, RequestHandler } from 'express';

import { Clock } from '../clock/clock.js';
import { CommonErrorCode } from '../errors/error-codes.js';

const MINUTE_MS = 60_000;

export type ThrottleDecision = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterMs: number };

interface Window {
    readonly startedAt: number;
    count: number;
}

/**
 * One general throttle for every API route (auth/accounts FR-011, changed
 * 2026-12-04, owner: "On the whole API, from one IP"): each source IP — `req.ip`,
 * which honours `TRUST_PROXY` — may make `API_REQUESTS_PER_MINUTE` requests
 * per fixed minute; the next gets `429 http.too-many-requests` with
 * `Retry-After`. Counters live in process memory and only for the current
 * minute of each source (FR-024): a lazy sweep drops every finished minute,
 * so nothing is held longer than about two minutes.
 */
export class RequestThrottle {
    private readonly windows = new Map<string, Window>();
    private lastSweepAt = 0;

    constructor(
        private readonly perMinute: number,
        private readonly clock: Clock,
    ) {}

    /** Sources with a counter held right now (tests, and a memory bound check). */
    get size(): number {
        return this.windows.size;
    }

    take(source: string): ThrottleDecision {
        const now = this.clock.now().getTime();
        this.sweep(now);
        const window = this.windows.get(source);
        if (!window || now - window.startedAt >= MINUTE_MS) {
            this.windows.set(source, { startedAt: now, count: 1 });
            return { allowed: true };
        }
        if (window.count >= this.perMinute) {
            return { allowed: false, retryAfterMs: window.startedAt + MINUTE_MS - now };
        }
        window.count++;
        return { allowed: true };
    }

    /** Express middleware: refuses a throttled request in the common error envelope. */
    handler(): RequestHandler {
        return (req: Request, res, next) => {
            const decision = this.take(req.ip ?? req.socket.remoteAddress ?? 'unknown');
            if (decision.allowed) {
                next();
                return;
            }
            const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
            res.setHeader('Retry-After', String(retryAfterSeconds));
            res.status(HttpStatus.TOO_MANY_REQUESTS).json({
                error: {
                    code: CommonErrorCode.TooManyRequests,
                    message: 'Too many requests. Try again later.',
                    details: { retryAfterSeconds },
                },
            });
        };
    }

    private sweep(now: number): void {
        if (now - this.lastSweepAt < MINUTE_MS) return;
        this.lastSweepAt = now;
        for (const [source, window] of this.windows) {
            if (now - window.startedAt >= MINUTE_MS) this.windows.delete(source);
        }
    }
}
