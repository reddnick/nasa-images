import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withUnhashedPages } from './ngsw-unhashed-pages.mts';

/** An `ngsw.json` shaped like the build's: one prefetch group, every file hashed. */
function manifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        configVersion: 1,
        timestamp: 1,
        index: '/index.csr.html',
        assetGroups: [
            {
                name: 'app',
                installMode: 'prefetch',
                updateMode: 'prefetch',
                cacheQueryOptions: { ignoreVary: true },
                urls: ['/favicon.ico', '/index.csr.html', '/index.html', '/main-ABCD1234.js', '/search/index.html'],
                patterns: [],
            },
        ],
        dataGroups: [],
        hashTable: {
            '/favicon.ico': 'f',
            '/index.csr.html': 'c',
            '/index.html': 'i',
            '/main-ABCD1234.js': 'm',
            '/search/index.html': 's',
        },
        navigationUrls: [{ positive: true, regex: '^\\/.*$' }],
        navigationRequestStrategy: 'performance',
        ...overrides,
    };
}

describe('ngsw-unhashed-pages (production 2026-12-07: the host appends to every HTML answer)', () => {
    it('drops every HTML page from the hash table and keeps it in its prefetch group, so the worker downloads it at install without checking it', () => {
        const { manifest: out, pages } = withUnhashedPages(manifest());

        assert.deepEqual(pages, ['/index.csr.html', '/index.html', '/search/index.html']);
        assert.deepEqual(out['hashTable'], { '/favicon.ico': 'f', '/main-ABCD1234.js': 'm' });
        assert.deepEqual(out['assetGroups'], manifest()['assetGroups']);
    });

    it('leaves every other field as the Angular CLI wrote it, in the same order', () => {
        const input = manifest({ appData: { build: 'x' } });
        const { manifest: out } = withUnhashedPages(input);

        assert.deepEqual(Object.keys(out), Object.keys(input));
        assert.deepEqual(out, { ...input, hashTable: { '/favicon.ico': 'f', '/main-ABCD1234.js': 'm' } });
    });

    it('is idempotent: a manifest already without page hashes comes back the same', () => {
        const once = withUnhashedPages(manifest()).manifest;
        const twice = withUnhashedPages(once);

        assert.deepEqual(twice.manifest, once);
        assert.deepEqual(twice.pages, []);
    });

    it('refuses a page in a lazy group: without a hash it would be stored only when used, outside the version', () => {
        const lazy = manifest({
            assetGroups: [
                {
                    name: 'app',
                    installMode: 'lazy',
                    updateMode: 'lazy',
                    urls: ['/index.csr.html'],
                    patterns: [],
                },
            ],
            hashTable: { '/index.csr.html': 'c' },
        });

        assert.throws(() => withUnhashedPages(lazy), /\/index\.csr\.html.*prefetch/);
    });

    it('refuses a manifest whose index no prefetch group downloads — the app could not start offline', () => {
        assert.throws(() => withUnhashedPages(manifest({ index: '/other.html' })), /index \/other\.html/);
    });

    it('refuses something that is not an ngsw.json', () => {
        assert.throws(() => withUnhashedPages({ hashTable: 3 }), /not an ngsw\.json/);
    });
});
