import { keepMostRecentlyUsed } from './history-cap';
import { RememberedQuery } from './history.models';

const T0 = 1_700_000_000_000;
const entry = (phrase: string, lastUsedAt: number): RememberedQuery => ({
    phrase,
    words: [phrase],
    firstUsedAt: T0,
    lastUsedAt,
    useCount: 1,
    openCount: 0,
    lastMatchCount: 1,
});

describe('keepMostRecentlyUsed', () => {
    it('FR-004: within the cap, every entry stays, in its order', () => {
        const entries = [entry('a', T0 + 2), entry('b', T0)];
        expect(keepMostRecentlyUsed(entries, 2)).toEqual(entries);
        expect(keepMostRecentlyUsed(entries, 2)).not.toBe(entries);
    });

    it('FR-004, FR-022: over the cap, the least recently used go first and the rest keep their order', () => {
        const entries = [
            entry('a', T0 + 4),
            entry('b', T0),
            entry('c', T0 + 2),
            entry('d', T0 + 1),
            entry('e', T0 + 3),
        ];
        expect(keepMostRecentlyUsed(entries, 3).map(e => e.phrase)).toEqual(['a', 'c', 'e']);
        expect(keepMostRecentlyUsed(entries, 0)).toEqual([]);
    });
});
