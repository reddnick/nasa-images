/**
 * The lower-case letters of the Russian JCUKEN keyboard layout — written as code
 * points, since the repository holds no Cyrillic text — and the QWERTY keys
 * they share, in the same order: the three letter rows, then the key left of 1.
 */
const JCUKEN_LETTERS = String.fromCodePoint(
    0x439,
    0x446,
    0x443,
    0x43a,
    0x435,
    0x43d,
    0x433,
    0x448,
    0x449,
    0x437,
    0x445,
    0x44a,
    0x444,
    0x44b,
    0x432,
    0x430,
    0x43f,
    0x440,
    0x43e,
    0x43b,
    0x434,
    0x436,
    0x44d,
    0x44f,
    0x447,
    0x441,
    0x43c,
    0x438,
    0x442,
    0x44c,
    0x431,
    0x44e,
    0x451,
);
const QWERTY_KEYS = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";

const LATIN_KEY: ReadonlyMap<string, string> = new Map(
    [...JCUKEN_LETTERS].map((letter, index) => [letter, QWERTY_KEYS.charAt(index)]),
);
const CYRILLIC = /\p{Script=Cyrillic}/u;

/**
 * FR-003 (changed 2026-12-06): the text as typed on a QWERTY keyboard set to
 * the Russian layout — the form the common-password list keeps a Cyrillic
 * password in. Characters that are not Cyrillic stay as they are; `null` when a
 * Cyrillic character has no key on that layout (a capital, or a letter of
 * another Cyrillic alphabet), so lower-case the text first.
 */
export function onLatinKeys(text: string): string | null {
    if (!CYRILLIC.test(text)) return text;
    let keys = '';
    for (const char of text) {
        const key = CYRILLIC.test(char) ? LATIN_KEY.get(char) : char;
        if (key === undefined) return null;
        keys += key;
    }
    return keys;
}
