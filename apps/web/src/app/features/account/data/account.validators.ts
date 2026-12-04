import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

import { ACCOUNT_MESSAGES } from './account-messages';

/** FR-002 — the same shape the API checks; the API stays the judge. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const EMAIL_MAX_LENGTH = 254;
/** FR-003 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

function text(control: AbstractControl): string {
    const value: unknown = control.value;
    return typeof value === 'string' ? value : '';
}

/** FR-002: trimmed, something@something.something, at most 254 characters. */
export const emailValidator: ValidatorFn = control => {
    const email = text(control).trim();
    if (email === '') return { emailRequired: true };
    if (email.length > EMAIL_MAX_LENGTH) return { emailTooLong: true };
    return EMAIL_SHAPE.test(email) ? null : { emailInvalid: true };
};

/** FR-003: 8–128 characters, any characters, never trimmed. The common list stays on the server. */
export const newPasswordValidator: ValidatorFn = control => {
    const password = text(control);
    if (password === '') return { passwordRequired: true };
    if (password.length < PASSWORD_MIN_LENGTH) return { passwordTooShort: true };
    return password.length > PASSWORD_MAX_LENGTH ? { passwordTooLong: true } : null;
};

/** A password being checked, not chosen: no length rule beyond the API's cap. */
export const currentPasswordValidator: ValidatorFn = control => {
    const password = text(control);
    if (password === '') return { passwordRequired: true };
    return password.length > PASSWORD_MAX_LENGTH ? { passwordTooLong: true } : null;
};

/** FR-017: the typed email is compared by the server; here only presence and the cap. */
export const deletionEmailValidator: ValidatorFn = control => {
    const email = text(control).trim();
    if (email === '') return { emailRequired: true };
    return email.length > EMAIL_MAX_LENGTH ? { emailTooLong: true } : null;
};

const MESSAGE_BY_ERROR: readonly (readonly [string, string])[] = [
    ['emailRequired', ACCOUNT_MESSAGES.emailRequired],
    ['emailInvalid', ACCOUNT_MESSAGES.emailInvalid],
    ['emailTooLong', ACCOUNT_MESSAGES.emailTooLong],
    ['passwordRequired', ACCOUNT_MESSAGES.passwordRequired],
    ['passwordTooShort', ACCOUNT_MESSAGES.passwordTooShort],
    ['passwordTooLong', ACCOUNT_MESSAGES.passwordTooLong],
];

/** The message of a control's first error, from `account-messages.ts` only. */
export function firstErrorMessage(errors: ValidationErrors | null): string | null {
    if (!errors) return null;
    return MESSAGE_BY_ERROR.find(([key]) => key in errors)?.[1] ?? null;
}
