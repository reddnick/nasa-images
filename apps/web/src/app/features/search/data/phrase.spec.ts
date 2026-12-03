import { isTooShort, normalisePhrase } from './phrase';

describe('normalisePhrase', () => {
    it('FR-002: trims leading and trailing whitespace', () => {
        expect(normalisePhrase('  moon  ')).toBe('moon');
    });

    it('FR-002: collapses any run of inner whitespace to one space', () => {
        expect(normalisePhrase('moon \t\n  landing')).toBe('moon landing');
    });

    it('FR-002: lower-cases the phrase', () => {
        expect(normalisePhrase('Moon Landing')).toBe('moon landing');
    });

    it('FR-002: two spellings that differ only in case and spacing are one phrase', () => {
        expect(normalisePhrase(' Moon  ')).toBe(normalisePhrase('moon'));
    });

    it('FR-002: whitespace-only input is the empty phrase', () => {
        expect(normalisePhrase(' \t ')).toBe('');
        expect(normalisePhrase('')).toBe('');
    });

    it('FR-002: punctuation-only input is the empty phrase too (spec Edge Cases)', () => {
        for (const raw of ['...', '!!!', '- -', '#$%', ' ;; ', '?!.,;', '??']) expect(normalisePhrase(raw)).toBe('');
        expect(normalisePhrase('c&d')).toBe('c&d');
        expect(normalisePhrase('φεγγάρι 🌕')).toBe('φεγγάρι 🌕');
    });

    it('FR-004: cuts the phrase at the maximum length after normalising', () => {
        expect(normalisePhrase('a'.repeat(150))).toHaveLength(100);
        expect(normalisePhrase('   ' + 'b'.repeat(150), 10)).toBe('b'.repeat(10));
    });

    it('FR-002: keeps punctuation and non-ASCII letters, lower-cased', () => {
        expect(normalisePhrase('Apollo-11 Ünïcode')).toBe('apollo-11 ünïcode');
    });
});

describe('isTooShort', () => {
    it('FR-004 (changed 2026-12-03): only letters and digits count toward the minimum', () => {
        for (const phrase of ['a!', '?x', 'a', '-1', 'x 🌕']) expect(isTooShort(phrase, 2)).toBe(true);
        for (const phrase of ['mo', '3d', 'a b', 'οκ', 'c&d']) expect(isTooShort(phrase, 2)).toBe(false);
    });

    it('FR-004 (changed 2026-12-03): the phrase itself keeps its punctuation — it is still the identity of the search', () => {
        expect(normalisePhrase(' A! ')).toBe('a!');
    });
});
