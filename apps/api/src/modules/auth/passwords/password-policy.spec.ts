import { COMMON_PASSWORDS } from './common-passwords.js';
import { isCommonPassword } from './password-policy.js';

describe('isCommonPassword', () => {
    it('FR-003: refuses a password from the common lists, ignoring case', () => {
        expect(isCommonPassword('password')).toBe(true);
        expect(isCommonPassword('PassWord')).toBe(true);
        expect(isCommonPassword('QWERTYUIOP')).toBe(true);
    });

    it.each(['password123', 'admin123', 'Password@123', 'Welcome123', '00000000'])(
        'FR-003 (changed 2026-12-04, QA re-test): refuses %s, near the top of breach-frequency lists',
        password => {
            expect(isCommonPassword(password)).toBe(true);
        },
    );

    it('FR-003: lets an uncommon password through', () => {
        expect(isCommonPassword('correct horse battery')).toBe(false);
    });

    it('FR-003: compares the password as typed — surrounding spaces make it a different password', () => {
        expect(isCommonPassword(' password ')).toBe(false);
    });

    it('FR-003 (changed 2026-12-04): ships the union of both lists, only entries that can pass the length rule, lower-cased', () => {
        expect(COMMON_PASSWORDS.size).toBe(46_832);
        for (const entry of COMMON_PASSWORDS) {
            expect(entry.length).toBeGreaterThanOrEqual(8);
            expect(entry.length).toBeLessThanOrEqual(128);
            expect(entry).toBe(entry.toLowerCase());
        }
    });

    it('FR-003 (changed 2026-12-06): no entry is in Cyrillic; a Cyrillic word is listed as the keys it is typed with on a Latin layout', () => {
        for (const entry of COMMON_PASSWORDS) expect(entry).not.toMatch(/\p{Script=Cyrillic}/u);
        // The same keys as the two most common Cyrillic-layout entries of the sources (a name, and the top letter row).
        expect(isCommonPassword('rhbcnbyf')).toBe(true);
        expect(isCommonPassword('qwertyuiop[]')).toBe(true);
    });

    it('FR-003 (changed 2026-12-06): refuses a Cyrillic password whose keys on a Latin layout are listed, ignoring case', () => {
        // A common name, then the top letter row, as code points: the repository holds no Cyrillic text.
        expect(isCommonPassword(String.fromCodePoint(0x43a, 0x440, 0x438, 0x441, 0x442, 0x438, 0x43d, 0x430))).toBe(
            true,
        );
        expect(
            isCommonPassword(
                String.fromCodePoint(0x419, 0x426, 0x423, 0x41a, 0x415, 0x41d, 0x413, 0x428, 0x429, 0x417),
            ),
        ).toBe(true);
        expect(
            isCommonPassword(String.fromCodePoint(0x43a, 0x440, 0x438, 0x441, 0x442, 0x438, 0x43d, 0x430, 0x457)),
        ).toBe(false);
    });
});
