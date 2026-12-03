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

    it('stops with a message naming every bad variable', () => {
        expect(() => parseEnv({ PORT: 'abc', CORS_ORIGINS: 'not a url', SESSION_COOKIE_SECURE: 'yes' })).toThrow(
            /PORT[\s\S]*CORS_ORIGINS[\s\S]*SESSION_COOKIE_SECURE/,
        );
    });
});
