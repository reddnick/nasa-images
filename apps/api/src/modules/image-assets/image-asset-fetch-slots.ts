import { Inject, Injectable } from '@nestjs/common';

import { IMAGE_ASSET_IN_FLIGHT_LIMITS } from './image-assets.constants.js';

/** `IMAGE_ASSETS_MAX_IN_FLIGHT` (every source together) and `IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP` (env). */
export interface InFlightLimits {
    readonly global: number;
    readonly perIp: number;
}

/** A slot to fetch with, released exactly once whatever the outcome — or a refusal that took nothing. */
export type SlotDecision = { readonly allowed: true; readonly release: () => void } | { readonly allowed: false };

const REFUSED: SlotDecision = { allowed: false };

/**
 * Bounds the upstream fetches in flight (review of `feat/platform-pwa`,
 * 2026-12-05): each one holds a socket for up to `IMAGE_ASSETS_TIMEOUT_MS`
 * and up to `IMAGE_ASSETS_MAX_BYTES` of memory, so the per-minute limit alone
 * let one source run its whole minute's quota at once. In process memory:
 * the counts are exact for one process and need no sweep, since an IP is
 * forgotten as soon as it has nothing in flight.
 */
@Injectable()
export class ImageAssetFetchSlots {
    private readonly bySource = new Map<string, number>();
    private total = 0;

    constructor(@Inject(IMAGE_ASSET_IN_FLIGHT_LIMITS) private readonly limits: InFlightLimits) {}

    /** Takes a slot for the source if both caps allow it. */
    acquire(source: string): SlotDecision {
        const held = this.bySource.get(source) ?? 0;
        if (this.total >= this.limits.global || held >= this.limits.perIp) return REFUSED;
        this.total += 1;
        this.bySource.set(source, held + 1);
        let isReleased = false;
        return {
            allowed: true,
            release: () => {
                if (isReleased) return;
                isReleased = true;
                this.free(source);
            },
        };
    }

    /** Fetches in flight now, from every source — for tests. */
    inFlight(): number {
        return this.total;
    }

    /** Sources with a fetch in flight — for tests. */
    sourceCount(): number {
        return this.bySource.size;
    }

    private free(source: string): void {
        this.total -= 1;
        const held = (this.bySource.get(source) ?? 1) - 1;
        if (held <= 0) this.bySource.delete(source);
        else this.bySource.set(source, held);
    }
}
