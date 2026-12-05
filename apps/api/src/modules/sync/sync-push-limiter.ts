import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { Clock } from '../../common/clock/clock.js';

import { SYNC_PUSH_LIMIT, SYNC_PUSH_WINDOW_MS } from './sync.constants.js';

export type PushDecision = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterMs: number };

const ALLOWED: PushDecision = { allowed: true };

/**
 * A per-account limit on pushes (security review of the API half, 2026-12-04): at
 * most `limit` in any sliding minute. The quota bounds live rows only;
 * tombstones stay for the account's life and receipts for 90 days, so an
 * account looping put and remove with fresh ids would otherwise grow the
 * database without end. In process memory, like the auth attempt limits:
 * a restart forgets it, and an account is forgotten a minute after its
 * last push.
 */
@Injectable()
export class SyncPushLimiter implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(SyncPushLimiter.name);
    private readonly pushes = new Map<string, number[]>();
    private sweepTimer: NodeJS.Timeout | undefined;

    constructor(
        private readonly clock: Clock,
        @Inject(SYNC_PUSH_LIMIT) private readonly limit: number,
    ) {}

    onModuleInit(): void {
        this.sweepTimer = setInterval(() => this.sweepSafely(), SYNC_PUSH_WINDOW_MS);
        this.sweepTimer.unref();
    }

    onModuleDestroy(): void {
        clearInterval(this.sweepTimer);
    }

    /** Counts a push of the account if it is within the limit; a refused one counts nothing. */
    take(accountId: string): PushDecision {
        const now = this.clock.now().getTime();
        const recent = (this.pushes.get(accountId) ?? []).filter(time => time > now - SYNC_PUSH_WINDOW_MS);
        const oldest = recent[0];
        if (recent.length >= this.limit && oldest !== undefined) {
            this.pushes.set(accountId, recent);
            return { allowed: false, retryAfterMs: oldest + SYNC_PUSH_WINDOW_MS - now };
        }
        recent.push(now);
        this.pushes.set(accountId, recent);
        return ALLOWED;
    }

    /** Forgets every account without a push in the last minute. */
    sweep(): void {
        const before = this.clock.now().getTime() - SYNC_PUSH_WINDOW_MS;
        for (const [accountId, times] of this.pushes) {
            const recent = times.filter(time => time > before);
            if (recent.length === 0) this.pushes.delete(accountId);
            else this.pushes.set(accountId, recent);
        }
    }

    /** How many accounts are remembered — for tests. */
    accountCount(): number {
        return this.pushes.size;
    }

    /** The scheduled sweep: a failure is logged with its message and stack, and the next tick tries again. */
    private sweepSafely(): void {
        try {
            this.sweep();
        } catch (error: unknown) {
            this.logger.error(
                `Sync push limiter sweep failed: ${error instanceof Error ? error.message : String(error)}`,
                error instanceof Error ? error.stack : undefined,
            );
        }
    }
}
