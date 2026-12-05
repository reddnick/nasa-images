import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { Clock } from '../../common/clock/clock.js';

import { IMAGE_ASSETS_LIMIT, IMAGE_ASSETS_WINDOW_MS } from './image-assets.constants.js';

export type SaveDecision = { readonly allowed: true } | { readonly allowed: false; readonly retryAfterMs: number };

const ALLOWED: SaveDecision = { allowed: true };

/**
 * The image proxy's own per-IP limit (platform/pwa plan «API contract ›
 * Throttling»), on top of the general throttle: at most `limit` saves in any
 * sliding minute, because each one makes the server fetch and hold up to
 * `IMAGE_ASSETS_MAX_BYTES`. In process memory, like `SyncPushLimiter`: a
 * restart forgets it, and a source is forgotten a minute after its last save.
 */
@Injectable()
export class ImageAssetLimiter implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(ImageAssetLimiter.name);
    private readonly saves = new Map<string, number[]>();
    private sweepTimer: NodeJS.Timeout | undefined;

    constructor(
        private readonly clock: Clock,
        @Inject(IMAGE_ASSETS_LIMIT) private readonly limit: number,
    ) {}

    onModuleInit(): void {
        this.sweepTimer = setInterval(() => this.sweepSafely(), IMAGE_ASSETS_WINDOW_MS);
        this.sweepTimer.unref();
    }

    onModuleDestroy(): void {
        clearInterval(this.sweepTimer);
    }

    /** Counts a save from the source if it is within the limit; a refused one counts nothing. */
    take(source: string): SaveDecision {
        const now = this.clock.now().getTime();
        const recent = (this.saves.get(source) ?? []).filter(time => time > now - IMAGE_ASSETS_WINDOW_MS);
        const oldest = recent[0];
        if (recent.length >= this.limit && oldest !== undefined) {
            this.saves.set(source, recent);
            return { allowed: false, retryAfterMs: oldest + IMAGE_ASSETS_WINDOW_MS - now };
        }
        recent.push(now);
        this.saves.set(source, recent);
        return ALLOWED;
    }

    /** Forgets every source without a save in the last minute. */
    sweep(): void {
        const before = this.clock.now().getTime() - IMAGE_ASSETS_WINDOW_MS;
        for (const [source, times] of this.saves) {
            const recent = times.filter(time => time > before);
            if (recent.length === 0) this.saves.delete(source);
            else this.saves.set(source, recent);
        }
    }

    /** How many sources are remembered — for tests. */
    sourceCount(): number {
        return this.saves.size;
    }

    /** The scheduled sweep: a failure is logged with its message and stack, and the next tick tries again. */
    private sweepSafely(): void {
        try {
            this.sweep();
        } catch (error: unknown) {
            this.logger.error(
                `Image asset limiter sweep failed: ${error instanceof Error ? error.message : String(error)}`,
                error instanceof Error ? error.stack : undefined,
            );
        }
    }
}
