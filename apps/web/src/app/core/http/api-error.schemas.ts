import { Checked, failed, isFilledString, isRecord, passed } from '../validation/checked';

/** The error envelope of our own API (auth/accounts plan «API contract»): `{ error: { code, message, details? } }`. */
export interface ApiErrorBody {
    readonly error: { readonly code: string; readonly message: string; readonly details?: unknown };
}

/** One entry of `details` on `validation.failed` / `auth.password-too-common`. */
export interface ApiFieldIssue {
    readonly path: string;
    readonly message: string;
}

/** `details` on `auth.too-many-attempts`. */
export interface ApiRetryDetails {
    readonly retryAfterSeconds: number;
}

/*
 * Read on every failed request, so they live in the initial bundle: hand
 * checks, not Zod (`core/validation/checked.ts`). Unknown fields are left
 * out of what they return, as `z.object` strips them. `details` stays
 * `unknown` — its two known shapes are read one by one, so a malformed
 * detail is dropped instead of failing the whole mapping.
 */

export const apiErrorBodySchema = {
    safeParse(value: unknown): Checked<ApiErrorBody> {
        if (!isRecord(value) || !isRecord(value['error'])) return failed('error', 'an object');
        const { code, message, details } = value['error'];
        if (!isFilledString(code)) return failed('error.code', 'a non-empty string');
        if (typeof message !== 'string') return failed('error.message', 'a string');
        return passed({ error: details === undefined ? { code, message } : { code, message, details } });
    },
};

export const apiFieldIssueSchema = {
    safeParse(value: unknown): Checked<ApiFieldIssue> {
        if (!isRecord(value)) return failed('', 'an object');
        const { path, message } = value;
        if (typeof path !== 'string') return failed('path', 'a string');
        if (typeof message !== 'string') return failed('message', 'a string');
        return passed({ path, message });
    },
};

export const apiRetryDetailsSchema = {
    safeParse(value: unknown): Checked<ApiRetryDetails> {
        const seconds = isRecord(value) ? value['retryAfterSeconds'] : undefined;
        if (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds < 0) {
            return failed('retryAfterSeconds', 'a whole number of seconds, 0 or more');
        }
        return passed({ retryAfterSeconds: seconds });
    },
};
