/** Where sign-in and sign-up go when there is no (acceptable) `returnUrl`. */
export const DEFAULT_RETURN_URL = '/search';

const BASE = 'https://app.invalid';

/**
 * Accepts a `returnUrl` only when it is a path of this app (auth/accounts plan
 * «Web › Domain and routes»): it starts with a single `/`, has no backslash
 * and parses to the same origin — `//host`, `/\host`, a scheme or an encoded
 * slash pair fall back to `/search` (no open redirect).
 */
export function safeReturnUrl(value: string | null | undefined): string {
    if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
        return DEFAULT_RETURN_URL;
    }
    if (/^\/%2f/i.test(value)) return DEFAULT_RETURN_URL;
    try {
        const parsed = new URL(value, BASE);
        return parsed.origin === BASE ? `${parsed.pathname}${parsed.search}${parsed.hash}` : DEFAULT_RETURN_URL;
    } catch {
        return DEFAULT_RETURN_URL;
    }
}
