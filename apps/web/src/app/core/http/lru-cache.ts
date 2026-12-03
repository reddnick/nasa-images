/**
 * A two-level LRU cache: groups (one per search phrase) hold entries (one
 * per batch). Recency is tracked per group — reading or writing any entry
 * marks its group as most recently used — and eviction drops whole groups,
 * which is what FR-014 asks for ("at most 50 phrases, least recently used
 * phrase first"). Entries expire individually after `ttlMs`.
 *
 * Pure TypeScript; the clock is injected so tests never wait.
 */
export interface GroupedLruCacheOptions {
    readonly maxGroups: number;
    readonly ttlMs: number;
    readonly now?: () => number;
}

interface Entry<T> {
    readonly value: T;
    readonly expiresAt: number;
}

export class GroupedLruCache<T> {
    /** Insertion order is recency order: the first key is the least recently used group. */
    private readonly groups = new Map<string, Map<string, Entry<T>>>();
    private readonly maxGroups: number;
    private readonly ttlMs: number;
    private readonly now: () => number;

    constructor(options: GroupedLruCacheOptions) {
        this.maxGroups = options.maxGroups;
        this.ttlMs = options.ttlMs;
        this.now = options.now ?? (() => Date.now());
    }

    get groupCount(): number {
        return this.groups.size;
    }

    /** The cached value, or `undefined` when missing or expired. Marks the group as recently used. */
    get(group: string, key: string): T | undefined {
        const entries = this.touch(group);
        const entry = entries?.get(key);
        if (!entries || !entry) return undefined;
        if (entry.expiresAt <= this.now()) {
            entries.delete(key);
            return undefined;
        }
        return entry.value;
    }

    /** Like `get` but without touching recency — for tests and diagnostics. */
    has(group: string, key: string): boolean {
        const entry = this.groups.get(group)?.get(key);
        return entry !== undefined && entry.expiresAt > this.now();
    }

    /** Stores a value; `ttlMs` overrides the cache-wide TTL for this entry only. */
    set(group: string, key: string, value: T, ttlMs: number = this.ttlMs): void {
        let entries = this.touch(group);
        if (!entries) {
            entries = new Map<string, Entry<T>>();
            this.groups.set(group, entries);
        }
        entries.set(key, { value, expiresAt: this.now() + ttlMs });
        this.evict();
    }

    /** Removes one entry, or the whole group when `key` is omitted. */
    delete(group: string, key?: string): void {
        if (key === undefined) {
            this.groups.delete(group);
        } else {
            this.groups.get(group)?.delete(key);
        }
    }

    clear(): void {
        this.groups.clear();
    }

    /** Moves the group to the most-recently-used end of the map. */
    private touch(group: string): Map<string, Entry<T>> | undefined {
        const entries = this.groups.get(group);
        if (!entries) return undefined;
        this.groups.delete(group);
        this.groups.set(group, entries);
        return entries;
    }

    private evict(): void {
        while (this.groups.size > this.maxGroups) {
            const oldest = this.groups.keys().next().value;
            if (oldest === undefined) break;
            this.groups.delete(oldest);
        }
    }
}
