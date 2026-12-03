import { parseEnv } from './env.schema.js';

describe('env schema', () => {
    it('applies the defaults of plan «Configuration» to an empty environment', () => {
        expect(parseEnv({})).toEqual({
            NODE_ENV: 'development',
            PORT: 3000,
            DATABASE_URL: 'data/api.sqlite',
            CORS_ORIGINS: ['http://localhost:4200'],
            SESSION_COOKIE_SECURE: true,
            TRUST_PROXY: 0,
        });
    });

    it('reads every variable from strings', () => {
        expect(
            parseEnv({
                NODE_ENV: 'production',
                PORT: '8080',
                DATABASE_URL: ':memory:',
                CORS_ORIGINS: 'https://a.example, https://b.example',
                SESSION_COOKIE_SECURE: 'false',
                TRUST_PROXY: '1',
            }),
        ).toEqual({
            NODE_ENV: 'production',
            PORT: 8080,
            DATABASE_URL: ':memory:',
            CORS_ORIGINS: ['https://a.example', 'https://b.example'],
            SESSION_COOKIE_SECURE: false,
            TRUST_PROXY: 1,
        });
    });

    it('review: in production, DATABASE_URL and CORS_ORIGINS must be set — no development defaults', () => {
        expect(() => parseEnv({ NODE_ENV: 'production' })).toThrow(
            /DATABASE_URL: Required when NODE_ENV=production[\s\S]*CORS_ORIGINS: Required when NODE_ENV=production/,
        );
        expect(() => parseEnv({ NODE_ENV: 'production', DATABASE_URL: '/var/lib/api/api.sqlite' })).toThrow(
            /CORS_ORIGINS/,
        );
        expect(
            parseEnv({
                NODE_ENV: 'production',
                DATABASE_URL: '/var/lib/api/api.sqlite',
                CORS_ORIGINS: 'https://images.example',
            }),
        ).toMatchObject({ DATABASE_URL: '/var/lib/api/api.sqlite', CORS_ORIGINS: ['https://images.example'] });
    });

    it('review: development and test keep the defaults', () => {
        for (const NODE_ENV of ['development', 'test']) {
            expect(parseEnv({ NODE_ENV })).toMatchObject({
                DATABASE_URL: 'data/api.sqlite',
                CORS_ORIGINS: ['http://localhost:4200'],
            });
        }
    });

    it('stops with a message naming every bad variable', () => {
        expect(() => parseEnv({ PORT: 'abc', CORS_ORIGINS: 'not a url', SESSION_COOKIE_SECURE: 'yes' })).toThrow(
            /PORT[\s\S]*CORS_ORIGINS[\s\S]*SESSION_COOKIE_SECURE/,
        );
    });
});
