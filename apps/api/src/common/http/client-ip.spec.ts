import { Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

import { signEdgeRequest, TEST_EDGE_SECRET } from '../../../test/support/edge-signature.js';
import { FakeClock } from '../../../test/support/fake-clock.js';

import { clientIpFromEdge } from './client-ip.js';

const HEADER = 'x-nf-client-connection-ip';

/** A request whose `ip` is a prototype getter, as Express defines it — the address of the trusted hop. */
function requestFrom(headers: Record<string, string>, path = '/api/v1/accounts/me'): Request {
    const proto = Object.defineProperty({}, 'ip', { get: () => '203.0.113.9', configurable: true });
    // Only `headers`, `path` and `ip` are read; the rest of Request is not needed here.
    return Object.assign(Object.create(proto) as Request, { headers, path });
}

describe('clientIpFromEdge (deploy 2026-12-06; review of chore/deploy, HIGH 3 and 4)', () => {
    let clock: FakeClock;
    let warnings: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
        clock = new FakeClock();
        warnings = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    function ipAfter(headers: Record<string, string>, middleware = newMiddleware(), path?: string): string | undefined {
        const req = requestFrom(headers, path);
        const next = vi.fn();
        middleware(req, {} as Response, next);
        expect(next).toHaveBeenCalledOnce();
        return req.ip;
    }

    function newMiddleware(): ReturnType<typeof clientIpFromEdge> {
        return clientIpFromEdge({
            header: 'X-NF-Client-Connection-IP',
            secret: TEST_EDGE_SECRET,
            clock,
            isQuiet: req => req.path === '/api/v1/health',
        });
    }

    const signed = (): string => signEdgeRequest(TEST_EDGE_SECRET, clock.now().getTime());

    it('a request Netlify signed: req.ip is the address in the header — what every per-IP limit keys on', () => {
        expect(ipAfter({ [HEADER]: '198.51.100.7', 'x-nf-sign': signed() })).toBe('198.51.100.7');
        expect(ipAfter({ [HEADER]: '2001:db8::1', 'x-nf-sign': signed() })).toBe('2001:db8::1');
        expect(warnings).not.toHaveBeenCalled();
    });

    it('a forged header without a valid signature is ignored: req.ip stays the trusted hop', () => {
        const forged = signEdgeRequest('not-the-secret-but-just-as-long-0000000', clock.now().getTime());
        const expired = signEdgeRequest(TEST_EDGE_SECRET, clock.now().getTime(), { exp: 0 });
        for (const sign of [undefined, 'garbage', forged, expired]) {
            const headers: Record<string, string> = { [HEADER]: '198.51.100.7' };
            if (sign !== undefined) headers['x-nf-sign'] = sign;
            expect(ipAfter(headers), String(sign).slice(0, 20)).toBe('203.0.113.9');
        }
    });

    it('a signed request without one usable address keeps the trusted hop', () => {
        for (const value of ['', 'not-an-ip', '198.51.100.7, 203.0.113.1', '198.51.100.7:443']) {
            expect(ipAfter({ [HEADER]: value, 'x-nf-sign': signed() }), value).toBe('203.0.113.9');
        }
        expect(ipAfter({ 'x-nf-sign': signed() })).toBe('203.0.113.9');
    });

    it('HIGH 4: falling back is reported — once per reason in ten minutes, naming the header, never the address', () => {
        const middleware = newMiddleware();
        for (let i = 0; i < 3; i++) ipAfter({ [HEADER]: '198.51.100.7' }, middleware);
        ipAfter({ 'x-nf-sign': signed() }, middleware);

        expect(warnings).toHaveBeenCalledTimes(2);
        expect(warnings.mock.calls[0]?.[0]).toMatch(
            /x-nf-client-connection-ip.*no valid Netlify signature \(missing\)/,
        );
        expect(warnings.mock.calls[1]?.[0]).toMatch(/no usable address in x-nf-client-connection-ip/);
        expect(JSON.stringify(warnings.mock.calls)).not.toContain('198.51.100.7');

        clock.advance(10 * 60_000);
        ipAfter({ [HEADER]: '198.51.100.7' }, middleware);
        expect(warnings).toHaveBeenCalledTimes(3);
    });

    it('the paths Render calls directly (the health check) fall back without a warning', () => {
        ipAfter({}, newMiddleware(), '/api/v1/health');
        expect(warnings).not.toHaveBeenCalled();
    });
});
