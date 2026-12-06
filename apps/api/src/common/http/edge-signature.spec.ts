import { signEdgeRequest, TEST_EDGE_SECRET } from '../../../test/support/edge-signature.js';

import { verifyEdgeSignature } from './edge-signature.js';

const NOW = Date.parse('2026-12-06T12:00:00.000Z');

describe('verifyEdgeSignature (review of chore/deploy, HIGH 3: Netlify signed proxy redirects)', () => {
    it('accepts the JWS Netlify signs with the shared secret for a production deploy', () => {
        expect(verifyEdgeSignature(signEdgeRequest(TEST_EDGE_SECRET, NOW), TEST_EDGE_SECRET, NOW)).toEqual({
            isValid: true,
        });
    });

    it('a request without a signature is not from Netlify', () => {
        expect(verifyEdgeSignature(undefined, TEST_EDGE_SECRET, NOW)).toEqual({ isValid: false, reason: 'missing' });
        expect(verifyEdgeSignature('', TEST_EDGE_SECRET, NOW)).toEqual({ isValid: false, reason: 'missing' });
    });

    it('refuses a signature made with another secret, or a payload changed after signing', () => {
        const other = signEdgeRequest('another-secret-of-the-same-length-000000', NOW);
        expect(verifyEdgeSignature(other, TEST_EDGE_SECRET, NOW)).toEqual({ isValid: false, reason: 'bad-signature' });

        const [head, , signature] = signEdgeRequest(TEST_EDGE_SECRET, NOW).split('.');
        const forged = Buffer.from(JSON.stringify({ iss: 'netlify', exp: NOW / 1000 + 9999 })).toString('base64url');
        expect(verifyEdgeSignature(`${head}.${forged}.${signature}`, TEST_EDGE_SECRET, NOW)).toEqual({
            isValid: false,
            reason: 'bad-signature',
        });
    });

    it('refuses an expired signature', () => {
        const expired = signEdgeRequest(TEST_EDGE_SECRET, NOW, { exp: Math.floor(NOW / 1000) - 1 });
        expect(verifyEdgeSignature(expired, TEST_EDGE_SECRET, NOW)).toEqual({ isValid: false, reason: 'expired' });
        const noExpiry = signEdgeRequest(TEST_EDGE_SECRET, NOW, { exp: 'tomorrow' });
        expect(verifyEdgeSignature(noExpiry, TEST_EDGE_SECRET, NOW)).toEqual({ isValid: false, reason: 'expired' });
    });

    it('refuses a token that is not HS256, not issued by Netlify, or for a deploy preview', () => {
        const none = signEdgeRequest(TEST_EDGE_SECRET, NOW, {}, { alg: 'none' });
        expect(verifyEdgeSignature(none, TEST_EDGE_SECRET, NOW)).toEqual({ isValid: false, reason: 'malformed' });
        const issuer = signEdgeRequest(TEST_EDGE_SECRET, NOW, { iss: 'someone' });
        expect(verifyEdgeSignature(issuer, TEST_EDGE_SECRET, NOW)).toEqual({ isValid: false, reason: 'wrong-claims' });
        const preview = signEdgeRequest(TEST_EDGE_SECRET, NOW, { deploy_context: 'deploy-preview' });
        expect(verifyEdgeSignature(preview, TEST_EDGE_SECRET, NOW)).toEqual({
            isValid: false,
            reason: 'wrong-claims',
        });
    });

    it('refuses anything that is not a compact JWS', () => {
        for (const token of ['abc', 'a.b', 'a.b.c.d', '!!.??.**', `${'x'.repeat(5000)}.a.b`]) {
            expect(verifyEdgeSignature(token, TEST_EDGE_SECRET, NOW), token.slice(0, 20)).toEqual({
                isValid: false,
                reason: 'malformed',
            });
        }
    });
});
