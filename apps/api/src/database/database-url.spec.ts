import { resolve } from 'node:path';

import { isDatabaseUrl, isRemoteDatabaseUrl, localPathOf } from './database-url.js';

describe('database URLs (ADR-0014)', () => {
    it('knows the forms libSQL opens', () => {
        for (const url of [':memory:', 'file:data/api.sqlite', 'libsql://db.turso.io', 'https://db.turso.io']) {
            expect(isDatabaseUrl(url), url).toBe(true);
        }
        for (const url of ['data/api.sqlite', '/var/lib/api.sqlite', 'postgres://db/api', '']) {
            expect(isDatabaseUrl(url), url).toBe(false);
        }
    });

    it('tells a remote database from a local one', () => {
        for (const url of ['libsql://db.turso.io', 'LIBSQL://db.turso.io', 'http://127.0.0.1:8080', 'wss://db']) {
            expect(isRemoteDatabaseUrl(url), url).toBe(true);
        }
        for (const url of [':memory:', 'file:data/api.sqlite', 'file::memory:']) {
            expect(isRemoteDatabaseUrl(url), url).toBe(false);
        }
    });

    it('finds the file of a file: URL — relative to the working directory or absolute', () => {
        expect(localPathOf('file:data/api.sqlite')).toBe(resolve('data/api.sqlite'));
        expect(localPathOf('file:/var/lib/api.sqlite')).toBe('/var/lib/api.sqlite');
        expect(localPathOf('file:///var/lib/api.sqlite')).toBe('/var/lib/api.sqlite');
        expect(localPathOf('file:data/api.sqlite?mode=rwc')).toBe(resolve('data/api.sqlite'));
    });

    it('has no file for an in-memory or a remote database', () => {
        for (const url of [':memory:', 'file::memory:', 'libsql://db.turso.io']) {
            expect(localPathOf(url), url).toBeNull();
        }
    });
});
