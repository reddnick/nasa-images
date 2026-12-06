import { parseEnv } from './env.schema.js';

describe('env schema', () => {
    it('applies the defaults of plan «Configuration» to an empty environment', () => {
        expect(parseEnv({})).toEqual({
            NODE_ENV: 'development',
            PORT: 3000,
            API_REQUESTS_PER_MINUTE: 120,
            DATABASE_URL: 'file:data/api.sqlite',
            DATABASE_TIMEOUT_MS: 15_000,
            CORS_ORIGINS: ['http://localhost:4200'],
            SESSION_COOKIE_SECURE: true,
            TRUST_PROXY: 0,
            SYNC_PUSHES_PER_MINUTE: 60,
            IMAGE_ASSETS_TIMEOUT_MS: 15_000,
            IMAGE_ASSETS_MAX_BYTES: 20_971_520,
            IMAGE_ASSETS_PER_MINUTE: 120,
            IMAGE_ASSETS_MAX_IN_FLIGHT: 16,
            IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP: 4,
        });
    });

    it('reads every variable from strings', () => {
        expect(
            parseEnv({
                NODE_ENV: 'production',
                PORT: '8080',
                API_REQUESTS_PER_MINUTE: '600',
                DATABASE_URL: ':memory:',
                CORS_ORIGINS: 'https://a.example, https://b.example',
                SESSION_COOKIE_SECURE: 'false',
                TRUST_PROXY: '1',
                SYNC_PUSHES_PER_MINUTE: '120',
                IMAGE_ASSETS_TIMEOUT_MS: '5000',
                IMAGE_ASSETS_MAX_BYTES: '1048576',
                IMAGE_ASSETS_PER_MINUTE: '30',
                IMAGE_ASSETS_MAX_IN_FLIGHT: '8',
                IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP: '2',
                DATABASE_AUTH_TOKEN: 'token',
                DATABASE_TIMEOUT_MS: '5000',
            }),
        ).toEqual({
            NODE_ENV: 'production',
            PORT: 8080,
            API_REQUESTS_PER_MINUTE: 600,
            DATABASE_URL: ':memory:',
            CORS_ORIGINS: ['https://a.example', 'https://b.example'],
            SESSION_COOKIE_SECURE: false,
            TRUST_PROXY: 1,
            SYNC_PUSHES_PER_MINUTE: 120,
            IMAGE_ASSETS_TIMEOUT_MS: 5000,
            IMAGE_ASSETS_MAX_BYTES: 1_048_576,
            IMAGE_ASSETS_PER_MINUTE: 30,
            IMAGE_ASSETS_MAX_IN_FLIGHT: 8,
            IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP: 2,
            DATABASE_AUTH_TOKEN: 'token',
            DATABASE_TIMEOUT_MS: 5000,
        });
    });

    it('review: in production, DATABASE_URL, CORS_ORIGINS and TRUST_PROXY must be set — no development defaults', () => {
        expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(
            /DATABASE_URL: Required when NODE_ENV=production[\s\S]*CORS_ORIGINS: Required when NODE_ENV=production[\s\S]*TRUST_PROXY: Required when NODE_ENV=production/,
        );
        expect(() =>
            parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'file:/var/lib/api/api.sqlite', TRUST_PROXY: '1' }),
        ).toThrow(/CORS_ORIGINS/);
        expect(
            parseEnv({
                NODE_ENV: 'production',
                DATABASE_URL: 'file:/var/lib/api/api.sqlite',
                CORS_ORIGINS: 'https://images.example',
                TRUST_PROXY: '1',
            }),
        ).toMatchObject({
            DATABASE_URL: 'file:/var/lib/api/api.sqlite',
            CORS_ORIGINS: ['https://images.example'],
            TRUST_PROXY: 1,
        });
    });

    it('security review: in production TRUST_PROXY must be written out — the per-source limits (FR-011) key on req.ip', () => {
        const production = {
            NODE_ENV: 'production',
            DATABASE_URL: 'file:/var/lib/api/api.sqlite',
            CORS_ORIGINS: 'https://images.example',
        };
        expect(() => parseEnv(production)).toThrow(/TRUST_PROXY: Required when NODE_ENV=production/);
        // A blank value is a forgotten one, not an explicit 0.
        expect(() => parseEnv({ ...production, TRUST_PROXY: '' })).toThrow(/TRUST_PROXY/);
        expect(() => parseEnv({ ...production, TRUST_PROXY: '  ' })).toThrow(/TRUST_PROXY/);
        // 0 is a valid answer when written explicitly: no proxy in front of the API.
        expect(parseEnv({ ...production, TRUST_PROXY: '0' })).toMatchObject({ TRUST_PROXY: 0 });
    });

    it('review: development and test keep the defaults', () => {
        for (const NODE_ENV of ['development', 'test']) {
            expect(parseEnv({ NODE_ENV })).toMatchObject({
                DATABASE_URL: 'file:data/api.sqlite',
                CORS_ORIGINS: ['http://localhost:4200'],
                TRUST_PROXY: 0,
            });
        }
    });

    it('ADR-0014: DATABASE_URL is a libSQL URL — :memory:, file:, libsql:, http(s): or ws(s):', () => {
        for (const DATABASE_URL of [
            ':memory:',
            'file:data/api.sqlite',
            'file:///var/lib/api.sqlite',
            'libsql://nasa-images-reddnick.turso.io',
            'https://nasa-images-reddnick.turso.io',
            'wss://nasa-images-reddnick.turso.io',
        ]) {
            expect(parseEnv({ DATABASE_URL }), DATABASE_URL).toMatchObject({ DATABASE_URL });
        }
        // A bare path was the better-sqlite3 form: it must now say file:.
        for (const DATABASE_URL of ['data/api.sqlite', '/var/lib/api.sqlite', 'postgres://db/api']) {
            expect(() => parseEnv({ DATABASE_URL }), DATABASE_URL).toThrow(/DATABASE_URL: .*file:/);
        }
    });

    it('ADR-0014: in production a remote DATABASE_URL needs DATABASE_AUTH_TOKEN; a local file does not', () => {
        const production = {
            NODE_ENV: 'production',
            CORS_ORIGINS: 'https://nasa-images.netlify.app',
            TRUST_PROXY: '1',
        };
        const remote = { ...production, DATABASE_URL: 'libsql://nasa-images-reddnick.turso.io' };
        expect(() => parseEnv(remote)).toThrow(/DATABASE_AUTH_TOKEN: Required when DATABASE_URL is remote/);
        expect(() => parseEnv({ ...remote, DATABASE_AUTH_TOKEN: ' ' })).toThrow(/DATABASE_AUTH_TOKEN/);
        expect(parseEnv({ ...remote, DATABASE_AUTH_TOKEN: 'secret' })).toMatchObject({ DATABASE_AUTH_TOKEN: 'secret' });
        expect(parseEnv({ ...production, DATABASE_URL: 'file:/var/lib/api.sqlite' })).not.toHaveProperty(
            'DATABASE_AUTH_TOKEN',
        );
        // Development may talk to a local sqld without a token.
        expect(parseEnv({ DATABASE_URL: 'http://127.0.0.1:8080' })).toMatchObject({
            DATABASE_URL: 'http://127.0.0.1:8080',
        });
    });

    it("review of chore/deploy: DATABASE_TIMEOUT_MS is a whole number of ms from 100 to 25 000 (under Netlify's 26 s)", () => {
        for (const DATABASE_TIMEOUT_MS of ['99', '25001', '1.5', 'soon', '']) {
            expect(() => parseEnv({ DATABASE_TIMEOUT_MS }), DATABASE_TIMEOUT_MS).toThrow(/DATABASE_TIMEOUT_MS/);
        }
        expect(parseEnv({ DATABASE_TIMEOUT_MS: '25000' })).toMatchObject({ DATABASE_TIMEOUT_MS: 25_000 });
    });

    it('review of chore/deploy, HIGH 4: in production CLIENT_IP_HEADER and EDGE_SIGNATURE_SECRET come together', () => {
        const production = {
            NODE_ENV: 'production',
            DATABASE_URL: 'file:/var/lib/api.sqlite',
            CORS_ORIGINS: 'https://nasa-images.netlify.app',
            TRUST_PROXY: '1',
        };
        const secret = 'x'.repeat(32);
        expect(() => parseEnv({ ...production, CLIENT_IP_HEADER: 'x-nf-client-connection-ip' })).toThrow(
            /EDGE_SIGNATURE_SECRET: Required when CLIENT_IP_HEADER is set/,
        );
        expect(() => parseEnv({ ...production, EDGE_SIGNATURE_SECRET: secret })).toThrow(
            /CLIENT_IP_HEADER: Required when EDGE_SIGNATURE_SECRET is set/,
        );
        expect(
            parseEnv({ ...production, CLIENT_IP_HEADER: 'x-nf-client-connection-ip', EDGE_SIGNATURE_SECRET: secret }),
        ).toMatchObject({ CLIENT_IP_HEADER: 'x-nf-client-connection-ip', EDGE_SIGNATURE_SECRET: secret });
        // Neither: TRUST_PROXY alone, as before.
        expect(parseEnv(production)).not.toHaveProperty('EDGE_SIGNATURE_SECRET');
    });

    it('review of chore/deploy, HIGH 3: EDGE_SIGNATURE_SECRET is at least 32 characters', () => {
        expect(() => parseEnv({ EDGE_SIGNATURE_SECRET: 'short' })).toThrow(/EDGE_SIGNATURE_SECRET/);
        expect(parseEnv({ EDGE_SIGNATURE_SECRET: 'y'.repeat(32) })).toMatchObject({
            EDGE_SIGNATURE_SECRET: 'y'.repeat(32),
        });
    });

    it('deploy 2026-12-06: CLIENT_IP_HEADER is an optional header name', () => {
        expect(parseEnv({})).not.toHaveProperty('CLIENT_IP_HEADER');
        expect(parseEnv({ CLIENT_IP_HEADER: 'x-nf-client-connection-ip' })).toMatchObject({
            CLIENT_IP_HEADER: 'x-nf-client-connection-ip',
        });
        for (const CLIENT_IP_HEADER of ['', 'x nf', 'x-ip: 1']) {
            expect(() => parseEnv({ CLIENT_IP_HEADER }), CLIENT_IP_HEADER).toThrow(/CLIENT_IP_HEADER/);
        }
    });

    it('refuses a TRUST_PROXY that is not a whole number of hops from 0 to 10', () => {
        for (const TRUST_PROXY of ['-1', '11', '1.5', 'yes', '']) {
            expect(() => parseEnv({ TRUST_PROXY }), TRUST_PROXY).toThrow(/TRUST_PROXY/);
        }
    });

    it('stops with a message naming every bad variable', () => {
        expect(() => parseEnv({ PORT: 'abc', CORS_ORIGINS: 'not a url', SESSION_COOKIE_SECURE: 'yes' })).toThrow(
            /PORT[\s\S]*CORS_ORIGINS[\s\S]*SESSION_COOKIE_SECURE/,
        );
    });

    it('security review of the API half, 2026-12-04: the sync push limit is a positive whole number', () => {
        expect(() => parseEnv({ SYNC_PUSHES_PER_MINUTE: '0' })).toThrow(/SYNC_PUSHES_PER_MINUTE/);
        expect(() => parseEnv({ SYNC_PUSHES_PER_MINUTE: '1.5' })).toThrow(/SYNC_PUSHES_PER_MINUTE/);
    });

    it('FR-011 (changed 2026-12-04): the general throttle rate is a whole number of at least 1', () => {
        expect(() => parseEnv({ API_REQUESTS_PER_MINUTE: '0' })).toThrow(/API_REQUESTS_PER_MINUTE/);
        expect(() => parseEnv({ API_REQUESTS_PER_MINUTE: 'lots' })).toThrow(/API_REQUESTS_PER_MINUTE/);
    });

    it('FR-011 (pwa plan «Configuration»): the image proxy timeout is a whole number of ms from 1 to 60 000', () => {
        for (const IMAGE_ASSETS_TIMEOUT_MS of ['0', '60001', '1.5', 'soon', '']) {
            expect(() => parseEnv({ IMAGE_ASSETS_TIMEOUT_MS }), IMAGE_ASSETS_TIMEOUT_MS).toThrow(
                /IMAGE_ASSETS_TIMEOUT_MS/,
            );
        }
        expect(parseEnv({ IMAGE_ASSETS_TIMEOUT_MS: '60000' })).toMatchObject({ IMAGE_ASSETS_TIMEOUT_MS: 60_000 });
    });

    it('FR-011 (pwa plan «Configuration»): the largest proxied image is 1 KB to 50 MB', () => {
        for (const IMAGE_ASSETS_MAX_BYTES of ['1023', '52428801', '2.5', 'big', '']) {
            expect(() => parseEnv({ IMAGE_ASSETS_MAX_BYTES }), IMAGE_ASSETS_MAX_BYTES).toThrow(
                /IMAGE_ASSETS_MAX_BYTES/,
            );
        }
        expect(parseEnv({ IMAGE_ASSETS_MAX_BYTES: '1024' })).toMatchObject({ IMAGE_ASSETS_MAX_BYTES: 1024 });
        expect(parseEnv({ IMAGE_ASSETS_MAX_BYTES: '52428800' })).toMatchObject({ IMAGE_ASSETS_MAX_BYTES: 52_428_800 });
    });

    it('FR-011 (pwa plan «Configuration»): the image saves one IP may make per minute is a positive whole number', () => {
        for (const IMAGE_ASSETS_PER_MINUTE of ['0', '100001', '1.5', 'many', '']) {
            expect(() => parseEnv({ IMAGE_ASSETS_PER_MINUTE }), IMAGE_ASSETS_PER_MINUTE).toThrow(
                /IMAGE_ASSETS_PER_MINUTE/,
            );
        }
    });

    it('review 2026-12-05: the image proxy in-flight caps are whole numbers — global 1–256, per IP 1–32', () => {
        for (const IMAGE_ASSETS_MAX_IN_FLIGHT of ['0', '257', '1.5', 'all', '']) {
            expect(() => parseEnv({ IMAGE_ASSETS_MAX_IN_FLIGHT }), IMAGE_ASSETS_MAX_IN_FLIGHT).toThrow(
                /IMAGE_ASSETS_MAX_IN_FLIGHT/,
            );
        }
        for (const IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP of ['0', '33', '1.5', 'all', '']) {
            expect(() => parseEnv({ IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP }), IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP).toThrow(
                /IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP/,
            );
        }
        expect(parseEnv({ IMAGE_ASSETS_MAX_IN_FLIGHT: '256', IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP: '32' })).toMatchObject({
            IMAGE_ASSETS_MAX_IN_FLIGHT: 256,
            IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP: 32,
        });
    });
});
