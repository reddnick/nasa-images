import { GroupedLruCache } from './lru-cache';

describe('GroupedLruCache', () => {
    let now: number;
    let cache: GroupedLruCache<string>;

    beforeEach(() => {
        now = 1_000_000;
        cache = new GroupedLruCache<string>({ maxGroups: 3, ttlMs: 1_000, now: () => now });
    });

    it('FR-014: returns a value set in the same group and key within the TTL', () => {
        cache.set('moon', 'page=1', 'first batch');
        now += 999;
        expect(cache.get('moon', 'page=1')).toBe('first batch');
    });

    it('FR-014: misses once the TTL has elapsed and forgets the entry', () => {
        cache.set('moon', 'page=1', 'first batch');
        now += 1_000;
        expect(cache.get('moon', 'page=1')).toBeUndefined();
        expect(cache.has('moon', 'page=1')).toBe(false);
    });

    it('FR-014: keys inside a group are independent batches of one phrase', () => {
        cache.set('moon', 'page=1', 'one');
        cache.set('moon', 'page=2', 'two');
        expect(cache.get('moon', 'page=1')).toBe('one');
        expect(cache.get('moon', 'page=2')).toBe('two');
        expect(cache.get('moon', 'page=3')).toBeUndefined();
        expect(cache.groupCount).toBe(1);
    });

    it('FR-014: adding one group past the maximum evicts the least recently used group', () => {
        cache.set('a', 'k', '1');
        cache.set('b', 'k', '2');
        cache.set('c', 'k', '3');
        cache.get('a', 'k'); // a is now the most recently used; b is the oldest
        cache.set('d', 'k', '4');
        expect(cache.groupCount).toBe(3);
        expect(cache.get('b', 'k')).toBeUndefined();
        expect(cache.get('a', 'k')).toBe('1');
        expect(cache.get('c', 'k')).toBe('3');
        expect(cache.get('d', 'k')).toBe('4');
    });

    it('FR-014: writing into an existing group refreshes its recency instead of adding a group', () => {
        cache.set('a', 'k', '1');
        cache.set('b', 'k', '2');
        cache.set('c', 'k', '3');
        cache.set('a', 'k2', '1b');
        cache.set('d', 'k', '4');
        expect(cache.get('a', 'k')).toBe('1');
        expect(cache.get('b', 'k')).toBeUndefined();
    });

    it('FR-014: an expired entry does not count as a hit but its group keeps its other entries', () => {
        cache.set('moon', 'page=1', 'one');
        now += 500;
        cache.set('moon', 'page=2', 'two');
        now += 600;
        expect(cache.get('moon', 'page=1')).toBeUndefined();
        expect(cache.get('moon', 'page=2')).toBe('two');
    });

    it('FR-014: a per-entry TTL overrides the cache-wide one', () => {
        cache.set('moon', 'page=1', 'long', 5_000);
        now += 4_999;
        expect(cache.get('moon', 'page=1')).toBe('long');
        now += 1;
        expect(cache.get('moon', 'page=1')).toBeUndefined();
    });

    it('FR-014: delete removes one entry or a whole group; clear removes everything', () => {
        cache.set('a', 'k1', '1');
        cache.set('a', 'k2', '2');
        cache.set('b', 'k', '3');
        cache.delete('a', 'k1');
        expect(cache.get('a', 'k1')).toBeUndefined();
        expect(cache.get('a', 'k2')).toBe('2');
        cache.delete('a');
        expect(cache.groupCount).toBe(1);
        cache.clear();
        expect(cache.groupCount).toBe(0);
    });
});
