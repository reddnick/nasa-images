import { itemKeyOfChange } from './item-keys';
import { LocalChange, OutboxCount, OutboxEntry } from './sync.models';
import { WireChange } from './sync.schemas';

/** FR-022, FR-027: what the outbox holds for `owner`, held changes included; nothing without an owner. */
export function outboxCount(entries: readonly OutboxEntry[], owner: string | null): OutboxCount {
    let pending = 0;
    let held = 0;
    for (const entry of entries) {
        if (owner === null || entry.accountId !== owner) continue;
        pending += 1;
        if (entry.held) held += 1;
    }
    return { pending, held };
}

/** What the next push sends, and the queued changes a newer change of their item made pointless. */
export interface OutboxBatch {
    readonly batch: readonly OutboxEntry[];
    readonly stale: readonly OutboxEntry[];
}

/**
 * FR-008, FR-018, FR-027 (plan «Effects» push): the owner's changes to send
 * next — the newest change of each item only, since a change replaces its
 * item whole (ADR-0009) and older ones of it are `stale`; changes held for
 * the quota wait; at most `size`, the oldest first. Another account's
 * changes are never sent (FR-018).
 */
export function nextBatch(entries: readonly OutboxEntry[], owner: string, size: number): OutboxBatch {
    const newest = new Map<string, OutboxEntry>();
    const stale: OutboxEntry[] = [];
    for (const entry of entries) {
        if (entry.accountId !== owner) continue;
        const known = newest.get(entry.itemKey);
        if (known === undefined) {
            newest.set(entry.itemKey, entry);
        } else if (entry.change.madeAt > known.change.madeAt) {
            stale.push(known);
            newest.set(entry.itemKey, entry);
        } else {
            stale.push(entry);
        }
    }
    const batch = [...newest.values()]
        .filter(entry => !entry.held)
        .sort((a, b) => a.change.madeAt - b.change.madeAt)
        .slice(0, size);
    return { batch, stale };
}

/**
 * FR-015 (changed 2026-12-05, QA re-test 2 BUG 2): the changes of a sent `batch` a refusal (422) names by
 * the `fields` of its issues (`changes.<i>.…`, in the order sent). A refusal that names none of them — the
 * account refused the batch as a whole — refuses every change of it: kept, it would block every change after.
 */
export function refusedEntries(batch: readonly OutboxEntry[], fields: readonly string[]): readonly OutboxEntry[] {
    const named = new Set<OutboxEntry>();
    for (const field of fields) {
        const index = /^changes\.(\d+)(?:\.|$)/.exec(field)?.[1];
        const entry = index === undefined ? undefined : batch[Number(index)];
        if (entry !== undefined) named.add(entry);
    }
    return named.size > 0 ? [...named] : batch;
}

/** FR-010: items whose own change still waits — a record from the account for them waits for the push. */
export function pendingItemKeys(entries: readonly OutboxEntry[], owner: string | null): Set<string> {
    const keys = new Set<string>();
    for (const entry of entries) if (entry.accountId === owner) keys.add(entry.itemKey);
    return keys;
}

/** How a local change is queued: whose it is, the cursor its author had pulled, its id and its time. */
export interface QueueContext {
    readonly accountId: string;
    readonly baseCursor: number;
    readonly nextId: () => string;
    readonly madeAt: (change: LocalChange) => number;
}

/** FR-015, ADR-0009: local changes as outbox entries of the account they were made under. */
export function toOutboxEntries(changes: readonly LocalChange[], context: QueueContext): OutboxEntry[] {
    return changes.map(change => ({
        accountId: context.accountId,
        itemKey: itemKeyOfChange(change),
        held: false,
        change: queued(change, context.nextId(), context.madeAt(change), context.baseCursor),
    }));
}

/** A `LocalChange` is a `WireChange` without these three fields; adding them back restores the union. */
function queued(change: LocalChange, id: string, madeAt: number, baseCursor: number): WireChange {
    return { ...change, id, madeAt, baseCursor };
}
