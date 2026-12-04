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
        expect(COMMON_PASSWORDS.size).toBe(46_862);
        for (const entry of COMMON_PASSWORDS) {
            expect(entry.length).toBeGreaterThanOrEqual(8);
            expect(entry.length).toBeLessThanOrEqual(128);
            expect(entry).toBe(entry.toLowerCase());
        }
    });
});
