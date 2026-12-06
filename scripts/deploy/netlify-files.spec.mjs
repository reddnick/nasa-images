import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { checkBuild, topLevelRoutes } from './check-netlify.mjs';
import { inlineScriptHashes, netlifyFiles, parseApiOrigin } from './netlify-files.mjs';
import { headersForPath, parseHeaders, parseRedirects, resolvePath } from './netlify-rules.mjs';

const START_UP = 'console.log("start-up")';
const sha = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const page = body =>
    `<html><head><script>${START_UP}</script><script type="application/json" id="ng-state">{}</script>` +
    `<script src="main-ABCD1234.js" type="module"></script></head><body>${body}</body></html>`;

/** A build shaped like `apps/web/dist/web/browser`. */
function fakeBuild() {
    const root = mkdtempSync(join(tmpdir(), 'netlify-files-'));
    const files = {
        'index.html': page('<script type="text/javascript">replay()</script>'),
        'index.csr.html': page(''),
        'search/index.html': page('search'),
        'privacy/index.html': page('privacy'),
        'main-ABCD1234.js': '',
        'chunk-EFGH_5-6.js': '',
        'styles-IJKL9012.css': '',
        'ngsw.json': '{}',
        'ngsw-worker.js': '',
        'safety-worker.js': '',
        'favicon.ico': '',
    };
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), content);
    }
    return root;
}

const ROUTES = [
    "{ path: '', children: [] }, { path: 'account', loadChildren }, { path: 'privacy', loadChildren }, { path: '**' }",
    "{ path: 'search', component }",
];

describe('netlify-files (deploy 2026-12-06)', () => {
    let root;
    before(() => {
        root = fakeBuild();
    });
    after(() => rmSync(root, { recursive: true, force: true }));

    it('a build passes every check: pages, app routes, 404s, caching, security headers, CSP, API proxy', () => {
        assert.deepEqual(checkBuild(root, ROUTES), []);
    });

    it('fails the check for a top-level route that is neither prebuilt nor a client route', () => {
        const failures = checkBuild(root, [...ROUTES, "{ path: 'gallery' }"]);
        assert.deepEqual(failures, ['route /gallery: expected 200, got 404']);
    });

    it('allows exactly the inline scripts a browser runs, by hash', () => {
        const { csp } = netlifyFiles(root, 'https://api.onrender.com');
        assert.match(csp, /script-src 'self' [^;]*/);
        assert.ok(csp.includes(sha(START_UP)));
        assert.ok(csp.includes(sha('replay()')));
        assert.ok(!csp.includes(sha('{}')), 'the JSON state script is data, not script');
        assert.ok(!/script-src[^;]*unsafe-inline/.test(csp));
    });

    it('proxies /api/* to the API origin it is given', () => {
        const { redirects } = netlifyFiles(root, 'https://nasa-images-api.onrender.com');
        const got = resolvePath('/api/v1/sync/changes', { files: new Set(), redirects: parseRedirects(redirects) });
        assert.deepEqual(got, { status: 200, proxy: 'https://nasa-images-api.onrender.com/api/v1/sync/changes' });
    });

    it('refuses an API origin that is missing, not https, or not bare', () => {
        assert.equal(parseApiOrigin(' https://nasa-images-api.onrender.com/ '), 'https://nasa-images-api.onrender.com');
        for (const value of [
            undefined,
            '',
            'nasa-images-api.onrender.com',
            'http://x.onrender.com',
            'https://x.io/api',
        ]) {
            assert.throws(() => parseApiOrigin(value), /API_ORIGIN/, String(value));
        }
    });

    it('hashes only executable inline scripts', () => {
        const html =
            '<script>a()</script><script type="module">b()</script><script type="application/ld+json">{}</script>' +
            '<script src="x.js"></script><script type=text/javascript>c()</script>';
        assert.deepEqual(inlineScriptHashes(html), [sha('a()'), sha('b()'), sha('c()')]);
    });

    it('finds the top-level route paths in route files', () => {
        assert.deepEqual(topLevelRoutes(ROUTES), ['/account', '/privacy', '/search']);
    });
});

describe('netlify-rules: the model of Netlify', () => {
    const site = {
        files: new Set(['/index.html', '/a.js', '/docs/index.html']),
        redirects: parseRedirects('/forced  /a.js  200!\n/docs  /index.html  200\n/*  /index.html  404\n'),
    };

    it('serves an existing file or folder index before an unforced rule', () => {
        assert.deepEqual(resolvePath('/a.js', site), { status: 200, file: '/a.js' });
        assert.deepEqual(resolvePath('/docs', site), { status: 200, file: '/docs/index.html' });
        assert.deepEqual(resolvePath('/docs/', site), { status: 200, file: '/docs/index.html' });
    });

    it('applies the first matching rule where no file is, and forced rules always', () => {
        assert.deepEqual(resolvePath('/forced', site), { status: 200, file: '/a.js' });
        assert.deepEqual(resolvePath('/b.js', site), { status: 404, file: '/index.html' });
    });

    it('joins a header set by two matching rules — why Cache-Control lives in one rule per path', () => {
        const rules = parseHeaders('/*\n  Cache-Control: no-cache\n/a.js\n  Cache-Control: immutable\n  X-A: 1\n');
        assert.deepEqual(headersForPath('/a.js', rules), { 'cache-control': 'no-cache, immutable', 'x-a': '1' });
        assert.deepEqual(headersForPath('/b.js', rules), { 'cache-control': 'no-cache' });
    });
});
