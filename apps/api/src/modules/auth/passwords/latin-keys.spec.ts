import { onLatinKeys } from './latin-keys.js';

// Cyrillic test input is written as code points: the repository holds no Cyrillic text.
const cyrillic = (...codePoints: readonly number[]): string => String.fromCodePoint(...codePoints);

describe('onLatinKeys', () => {
    it('FR-003 (changed 2026-12-06): gives the QWERTY keys a JCUKEN-layout word is typed with', () => {
        // The top letter row of the Russian layout, then a common name.
        expect(onLatinKeys(cyrillic(0x439, 0x446, 0x443, 0x43a, 0x435, 0x43d))).toBe('qwerty');
        expect(onLatinKeys(cyrillic(0x43a, 0x440, 0x438, 0x441, 0x442, 0x438, 0x43d, 0x430))).toBe('rhbcnbyf');
    });

    it('FR-003 (changed 2026-12-06): keeps every character that is not Cyrillic as it is', () => {
        expect(onLatinKeys('password1')).toBe('password1');
        expect(onLatinKeys(`1${cyrillic(0x439)}2${cyrillic(0x446)}@mail.ru`)).toBe('1q2w@mail.ru');
    });

    it('FR-003 (changed 2026-12-06): maps the keys with punctuation on them, and the key left of 1', () => {
        expect(onLatinKeys(cyrillic(0x445, 0x44a, 0x436, 0x44d, 0x431, 0x44e, 0x451))).toBe("[];',.`");
    });

    it('FR-003 (changed 2026-12-06): has no keys for a Cyrillic letter off the layout, or a capital', () => {
        expect(onLatinKeys(cyrillic(0x440, 0x457))).toBeNull();
        expect(onLatinKeys(cyrillic(0x41a))).toBeNull();
    });
});
