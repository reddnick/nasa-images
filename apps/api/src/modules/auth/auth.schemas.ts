import { z } from 'zod';

import { EMAIL_MAX_LENGTH, EMAIL_SHAPE, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './auth.constants.js';

/** FR-002: trimmed, compared without case, at most 254 characters, something@something.something. */
export const emailSchema = z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'Enter your email.')
    .max(EMAIL_MAX_LENGTH, `Use at most ${EMAIL_MAX_LENGTH} characters.`)
    .regex(EMAIL_SHAPE, 'Enter an email address like name@example.com.');

/** FR-003: 8–128 characters, any characters, kept exactly as typed. The common-list check is the service's. */
export const newPasswordSchema = z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
    .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`);

/** A password being checked, not chosen: no minimum to disclose, the maximum bounds the hashing work. */
const enteredPasswordSchema = z
    .string()
    .min(1, 'Enter your password.')
    .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`);

export const signUpSchema = z.strictObject({
    email: emailSchema,
    password: newPasswordSchema,
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const signInSchema = z.strictObject({
    email: emailSchema,
    password: enteredPasswordSchema,
});
export type SignInInput = z.infer<typeof signInSchema>;

export const changePasswordSchema = z.strictObject({
    currentPassword: enteredPasswordSchema,
    newPassword: newPasswordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/**
 * FR-017 (changed 2026-12-03): deletion is confirmed by the password, or —
 * "forgot your password?" on a signed-in device — by the account's email.
 */
export const deleteAccountSchema = z.discriminatedUnion('confirmation', [
    z.strictObject({ confirmation: z.literal('password'), password: enteredPasswordSchema }),
    z.strictObject({
        confirmation: z.literal('email'),
        email: z
            .string()
            .trim()
            .toLowerCase()
            .min(1, 'Enter your email.')
            .max(EMAIL_MAX_LENGTH, `Use at most ${EMAIL_MAX_LENGTH} characters.`),
    }),
]);
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
