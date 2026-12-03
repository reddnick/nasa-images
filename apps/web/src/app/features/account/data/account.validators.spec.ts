import { FormControl } from '@angular/forms';

import { ACCOUNT_MESSAGES } from './account-messages';
import {
    currentPasswordValidator,
    deletionEmailValidator,
    emailValidator,
    firstErrorMessage,
    newPasswordValidator,
} from './account.validators';

describe('account validators', () => {
    describe('emailValidator (FR-002)', () => {
        const check = (value: string): ReturnType<typeof emailValidator> => emailValidator(new FormControl(value));

        it('accepts an address, trimmed, of any letter case', () => {
            expect(check('Ann@Example.com ')).toBeNull();
        });

        it('requires a value, spaces alone are empty', () => {
            expect(check('   ')).toEqual({ emailRequired: true });
        });

        it.each(['ann', 'ann@example', '@example.com', 'ann@@example.com', 'an n@example.com'])(
            'refuses %s, which does not look like something@something.something',
            value => expect(check(value)).toEqual({ emailInvalid: true }),
        );

        it('accepts 254 characters and refuses 255', () => {
            const local = (length: number): string => 'a'.repeat(length - '@example.com'.length) + '@example.com';
            expect(check(local(254))).toBeNull();
            expect(check(local(255))).toEqual({ emailTooLong: true });
        });
    });

    describe('newPasswordValidator (FR-003)', () => {
        const check = (value: string): ReturnType<typeof newPasswordValidator> =>
            newPasswordValidator(new FormControl(value));

        it('accepts 8 and 128 characters, any kind', () => {
            expect(check('12345678')).toBeNull();
            expect(check('ä'.repeat(128))).toBeNull();
        });

        it('refuses 7 and 129 characters with the rule that failed', () => {
            expect(check('1234567')).toEqual({ passwordTooShort: true });
            expect(check('x'.repeat(129))).toEqual({ passwordTooLong: true });
        });

        it('never trims: surrounding spaces count toward the length', () => {
            expect(check('  123456')).toBeNull();
            expect(check('        ')).toBeNull();
        });

        it('requires a value', () => {
            expect(check('')).toEqual({ passwordRequired: true });
        });
    });

    describe('currentPasswordValidator', () => {
        it('requires a value up to 128 characters and has no other rule', () => {
            expect(currentPasswordValidator(new FormControl(''))).toEqual({ passwordRequired: true });
            expect(currentPasswordValidator(new FormControl('a'))).toBeNull();
            expect(currentPasswordValidator(new FormControl('x'.repeat(129)))).toEqual({ passwordTooLong: true });
        });
    });

    describe('deletionEmailValidator (FR-017)', () => {
        it('requires a value up to 254 characters; the match is the server’s', () => {
            expect(deletionEmailValidator(new FormControl(' '))).toEqual({ emailRequired: true });
            expect(deletionEmailValidator(new FormControl('whatever'))).toBeNull();
            expect(deletionEmailValidator(new FormControl('a'.repeat(255)))).toEqual({ emailTooLong: true });
        });
    });

    describe('firstErrorMessage', () => {
        it('reads every message from account-messages', () => {
            expect(firstErrorMessage({ emailRequired: true })).toBe(ACCOUNT_MESSAGES.emailRequired);
            expect(firstErrorMessage({ emailInvalid: true })).toBe(ACCOUNT_MESSAGES.emailInvalid);
            expect(firstErrorMessage({ emailTooLong: true })).toBe(ACCOUNT_MESSAGES.emailTooLong);
            expect(firstErrorMessage({ passwordRequired: true })).toBe(ACCOUNT_MESSAGES.passwordRequired);
            expect(firstErrorMessage({ passwordTooShort: true })).toBe(ACCOUNT_MESSAGES.passwordTooShort);
            expect(firstErrorMessage({ passwordTooLong: true })).toBe(ACCOUNT_MESSAGES.passwordTooLong);
            expect(firstErrorMessage(null)).toBeNull();
        });
    });
});
