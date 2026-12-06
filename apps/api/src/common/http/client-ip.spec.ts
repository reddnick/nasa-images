import type { Request, Response } from 'express';

import { clientIpFromHeader } from './client-ip.js';

/** A request whose `ip` is a prototype getter, as Express defines it — the address of the trusted hop. */
function requestFrom(headers: Record<string, string>, trustedIp: string): Request {
    const proto = Object.defineProperty({}, 'ip', { get: () => trustedIp, configurable: true });
    // Only `headers` and `ip` are read; the rest of Request is not needed here.
    return Object.assign(Object.create(proto) as Request, { headers });
}

function ipAfter(header: string, headers: Record<string, string>): string | undefined {
    const req = requestFrom(headers, '203.0.113.9');
    const next = vi.fn();
    clientIpFromHeader(header)(req, {} as Response, next);
    expect(next).toHaveBeenCalledOnce();
    return req.ip;
}

describe('clientIpFromHeader (deploy 2026-12-06: Netlify in front of Render)', () => {
    it('makes req.ip the address the edge proxy names — what the throttle, sign-in limits and image proxy key on', () => {
        expect(ipAfter('X-NF-Client-Connection-IP', { 'x-nf-client-connection-ip': '198.51.100.7' })).toBe(
            '198.51.100.7',
        );
    });

    it('takes an IPv6 address as it is', () => {
        expect(ipAfter('x-nf-client-connection-ip', { 'x-nf-client-connection-ip': '2001:db8::1' })).toBe(
            '2001:db8::1',
        );
    });

    it('ignores a missing header, a list or anything that is not one address: req.ip stays the trusted hop', () => {
        for (const value of ['', 'not-an-ip', '198.51.100.7, 203.0.113.1', '198.51.100.7:443']) {
            expect(ipAfter('x-nf-client-connection-ip', { 'x-nf-client-connection-ip': value }), value).toBe(
                '203.0.113.9',
            );
        }
        expect(ipAfter('x-nf-client-connection-ip', {})).toBe('203.0.113.9');
    });
});
