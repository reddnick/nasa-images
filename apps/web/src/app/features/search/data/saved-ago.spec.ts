import { savedAgo } from './saved-ago';

const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
const MINUTE = 60_000;

describe('savedAgo', () => {
    it.each([
        [NOW - 10_000, 'Saved just now'],
        [NOW - 5 * MINUTE, 'Saved 5 minutes ago'],
        [NOW - 2 * 60 * MINUTE, 'Saved 2 hours ago'],
        [NOW - 24 * 60 * MINUTE, 'Saved yesterday'],
        [NOW - 3 * 24 * 60 * MINUTE, 'Saved 3 days ago'],
        [NOW + 5 * MINUTE, 'Saved just now'],
    ])('PWA FR-009: a batch saved at %s reads "%s"', (savedAt, expected) => {
        expect(savedAgo(savedAt, NOW)).toBe(expected);
    });
});
