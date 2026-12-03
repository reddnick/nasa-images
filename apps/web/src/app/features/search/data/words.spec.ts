import { splitWords } from './words';

describe('splitWords', () => {
    it('FR-008: splits on whitespace and lower-cases', () => {
        expect(splitWords('Moon Landing')).toEqual(['moon', 'landing']);
    });

    it('FR-008: punctuation separates words and never becomes one', () => {
        expect(splitWords('sts-1 #2, apollo!')).toEqual(['sts', '1', '2', 'apollo']);
    });

    it('FR-008: letters and digits of any script count; symbols and emoji do not', () => {
        expect(splitWords('φεγγάρι 🌕 月球')).toEqual(['φεγγάρι', '月球']);
    });

    it('FR-008: empty or symbol-only input has no words', () => {
        expect(splitWords('')).toEqual([]);
        expect(splitWords(' ... ')).toEqual([]);
    });
});
