import { createHmac } from 'node:crypto';

/** A secret as long as production requires (32+ characters). */
export const TEST_EDGE_SECRET = 'test-edge-secret-0123456789abcdef-0123';

export interface EdgeClaims {
    readonly iss?: unknown;
    readonly exp?: unknown;
    readonly deploy_context?: unknown;
    readonly site_url?: unknown;
    readonly netlify_id?: unknown;
}

function base64url(value: string | Buffer): string {
    return Buffer.from(value).toString('base64url');
}

/**
 * The `X-Nf-Sign` value Netlify sends on a signed proxy redirect: a compact JWS, HS256, over
 * `{ deploy_context, exp, iss: "netlify", netlify_id, site_url }` (Netlify docs, «Signed proxy redirects»).
 * `nowMs` sets `exp` a minute ahead unless `claims` gives one.
 */
export function signEdgeRequest(
    secret: string,
    nowMs: number,
    claims: EdgeClaims = {},
    header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' },
): string {
    const payload = {
        deploy_context: 'production',
        exp: Math.floor(nowMs / 1000) + 60,
        iss: 'netlify',
        netlify_id: '1be0f471-6532-45ff-b1b1-f9c66ea24dc1',
        site_url: 'https://nasa-images.netlify.app',
        ...claims,
    };
    const signingInput = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
    return `${signingInput}.${base64url(createHmac('sha256', secret).update(signingInput).digest())}`;
}
