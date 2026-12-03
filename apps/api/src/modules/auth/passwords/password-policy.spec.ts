import { COMMON_PASSWORDS } from './common-passwords.js';
import { isCommonPassword } from './password-policy.js';

describe('isCommonPassword', () => {
    it('FR-003: refuses a password from the 10 000 most common, ignoring case', () => {
        expect(isCommonPassword('password')).toBe(true);
        expect(isCommonPassword('PassWord')).toBe(true);
        expect(isCommonPassword('QWERTYUIOP')).toBe(true);
    });

    it('FR-003: lets an uncommon password through', () => {
        expect(isCommonPassword('correct horse battery')).toBe(false);
    });

    it('FR-003: compares the password as typed — surrounding spaces make it a different password', () => {
        expect(isCommonPassword(' password ')).toBe(false);
    });

    it('ships only the entries that can pass the length rule, lower-cased', () => {
        expect(COMMON_PASSWORDS.size).toBe(2087);
        for (const entry of COMMON_PASSWORDS) {
            expect(entry.length).toBeGreaterThanOrEqual(8);
            expect(entry).toBe(entry.toLowerCase());
        }
    });
});
