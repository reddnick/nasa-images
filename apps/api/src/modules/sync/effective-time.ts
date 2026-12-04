/**
 * Effective time (ADR-0009, FR-011, FR-014): "later" on the server's clock,
 * derived from the device's own clock corrected by that device's offset at
 * the moment it sent — the skew appears in both `madeAt` and `sentAt`, so it
 * cancels. Pure; no I/O.
 */

/** One push as the server saw it: when it arrived, and how far the device's clock is from the server's. */
export interface PushClock {
    readonly receivedAt: number;
    /** `receivedAt − sentAt`: add it to a device time to get a server time. */
    readonly offset: number;
}

/** A version or range marker the account holds: its effective time and its place in the order. */
export interface Placed {
    readonly at: number;
    readonly seq: number;
}

export function pushClockOf(receivedAt: number, sentAt: number): PushClock {
    return { receivedAt, offset: receivedAt - sentAt };
}

/** A device timestamp on the server's clock, never after the push arrived. */
export function rebase(clock: PushClock, deviceTime: number): number {
    return Math.min(deviceTime + clock.offset, clock.receivedAt);
}

/**
 * The effective time of a change: `madeAt` rebased, then at least one
 * millisecond after every version or marker of the item that its author had
 * already pulled (`seq ≤ baseCursor`) — a change never sorts before what its
 * author saw.
 */
export function effectiveTimeOf(
    clock: PushClock,
    madeAt: number,
    baseCursor: number,
    held: readonly (Placed | null)[],
): number {
    let effectiveAt = rebase(clock, madeAt);
    for (const version of held) {
        if (version !== null && version.seq <= baseCursor) effectiveAt = Math.max(effectiveAt, version.at + 1);
    }
    return effectiveAt;
}
