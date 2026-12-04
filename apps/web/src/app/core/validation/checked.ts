/**
 * Hand-written checks for the few shapes the initial bundle reads — the
 * account and our API's error envelope (root CLAUDE.md → Validate at every
 * boundary). Zod stays the validator of every lazy domain; keeping it out of
 * `main` keeps its schema kinds out too, because the bundler puts each Zod
 * module whole into the first chunk that imports it (sync plan
 * «Registration», T462). The result reads like Zod's `safeParse`.
 */
export type Checked<T> =
    | { readonly success: true; readonly data: T }
    | { readonly success: false; readonly error: CheckFailure; readonly data?: undefined };

/** Where the value broke the shape, and what was expected there — never the value itself (it may be personal). */
export interface CheckFailure {
    readonly path: string;
    readonly expected: string;
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function passed<T>(data: T): Checked<T> {
    return { success: true, data };
}

export function failed<T>(path: string, expected: string): Checked<T> {
    return { success: false, error: { path, expected } };
}

/** A string of at least one character. */
export function isFilledString(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0;
}

/** An ISO 8601 UTC date-time, as `JSON.stringify(new Date())` writes it (seconds and fraction optional). */
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z$/;

export function isIsoDateTime(value: unknown): value is string {
    return typeof value === 'string' && ISO_DATE_TIME.test(value) && !Number.isNaN(Date.parse(value));
}
