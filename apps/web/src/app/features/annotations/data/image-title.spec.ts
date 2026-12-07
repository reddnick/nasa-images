import { MAX_IMAGE_TITLE_LENGTH } from './annotations.schemas';
import { knownTitle, toImageTitle } from './image-title';

describe('toImageTitle', () => {
    it("sync FR-007: the search result's title, trimmed", () => {
        expect(toImageTitle('  Gale crater ')).toBe('Gale crater');
    });

    it('sync FR-007, FR-026: a long title is cut to the limit the account accepts', () => {
        expect(toImageTitle('x'.repeat(MAX_IMAGE_TITLE_LENGTH + 20))).toHaveLength(MAX_IMAGE_TITLE_LENGTH);
    });

    it('sync FR-007: no title is better than an empty one', () => {
        expect(toImageTitle('   ')).toBeUndefined();
        expect(toImageTitle('')).toBeUndefined();
    });
});

describe('knownTitle', () => {
    it('QA 2026-12-07 BUG 2: a stored title of whitespace only is no title; a real one is kept', () => {
        expect(knownTitle('   ')).toBeUndefined();
        expect(knownTitle(undefined)).toBeUndefined();
        expect(knownTitle('Moon')).toBe('Moon');
    });
});
