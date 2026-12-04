import * as z from 'zod/mini';

/**
 * The error envelope of our own API (auth/accounts plan «API contract»):
 * `{ error: { code, message, details? } }`. `details` stays `unknown` here —
 * its two known shapes are read one by one, so a malformed detail is
 * dropped instead of failing the whole mapping.
 */
export const apiErrorBodySchema = z.object({
    error: z.object({
        code: z.string().check(z.minLength(1)),
        message: z.string(),
        details: z.optional(z.unknown()),
    }),
});

/** One entry of `details` on `validation.failed` / `auth.password-too-common`. */
export const apiFieldIssueSchema = z.object({
    path: z.string(),
    message: z.string(),
});

/** `details` on `auth.too-many-attempts`. */
export const apiRetryDetailsSchema = z.object({
    retryAfterSeconds: z.number().check(z.int(), z.nonnegative()),
});
