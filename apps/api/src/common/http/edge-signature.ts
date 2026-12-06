import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Netlify's signed proxy redirects (review of chore/deploy, HIGH 3): with `signed = "<VAR>"` on a
 * `[[redirects]]` proxy rule in netlify.toml, Netlify sends every proxied request an `X-Nf-Sign` header,
 * a compact JWS signed HS256 with the value of that environment variable, over
 * `{ deploy_context, exp, iss: "netlify", netlify_id, site_url }`.
 * https://docs.netlify.com/manage/routing/redirects/rewrites-proxies/#signed-proxy-redirects
 *
 * Only a request that carries a valid one came through Netlify; any other — a direct call to the
 * Render URL — may have set Netlify's headers itself.
 */
export const EDGE_SIGNATURE_HEADER = 'x-nf-sign';

export type EdgeSignatureCheck =
    | { readonly isValid: true }
    | {
          readonly isValid: false;
          readonly reason: 'missing' | 'malformed' | 'bad-signature' | 'expired' | 'wrong-claims';
      };

/** Longer than any token Netlify sends; a bigger header is refused before any decoding. */
const MAX_TOKEN_LENGTH = 4096;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

function decodeJson(part: string): unknown {
    try {
        const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
        return value;
    } catch {
        return null;
    }
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks `token` against `secret` at `nowMs`: the HS256 signature (constant-time), then the claims —
 * issued by Netlify, not expired, for the production deploy (a deploy preview proxying to the same API
 * is not trusted with the visitor's address).
 */
export function verifyEdgeSignature(token: string | undefined, secret: string, nowMs: number): EdgeSignatureCheck {
    if (token === undefined || token === '') return { isValid: false, reason: 'missing' };
    const parts = token.split('.');
    if (token.length > MAX_TOKEN_LENGTH || parts.length !== 3 || !parts.every(part => BASE64URL.test(part))) {
        return { isValid: false, reason: 'malformed' };
    }
    const [head = '', body = '', signature = ''] = parts;
    const header = decodeJson(head);
    if (!isRecord(header) || header['alg'] !== 'HS256') return { isValid: false, reason: 'malformed' };
    const expected = createHmac('sha256', secret).update(`${head}.${body}`).digest();
    const given = Buffer.from(signature, 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return { isValid: false, reason: 'bad-signature' };
    }
    const claims = decodeJson(body);
    if (!isRecord(claims)) return { isValid: false, reason: 'malformed' };
    const exp = claims['exp'];
    if (typeof exp !== 'number' || exp * 1000 <= nowMs) return { isValid: false, reason: 'expired' };
    if (claims['iss'] !== 'netlify' || claims['deploy_context'] !== 'production') {
        return { isValid: false, reason: 'wrong-claims' };
    }
    return { isValid: true };
}
