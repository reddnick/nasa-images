import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { checkBuild, readRedirects, topLevelRoutes } from './check-netlify.mjs';
import { inlineScriptHashes, netlifyFiles } from './netlify-files.mjs';
import { headersForPath, parseHeaders, parseTomlRedirects, resolvePath } from './netlify-rules.mjs';

const BUILD_STEP = join(import.meta.dirname, 'netlify-build.mjs');
const REDIRECTS = readRedirects();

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

    it('a build passes every check: pages, app routes, 404s, caching, security headers, CSP, signed API proxy', () => {
        assert.deepEqual(checkBuild(root, ROUTES, REDIRECTS), []);
    });

    it('fails the check for a top-level route that is neither prebuilt nor a client route', () => {
        const failures = checkBuild(root, [...ROUTES, "{ path: 'gallery' }"], REDIRECTS);
        assert.deepEqual(failures, ['route /gallery: expected 200 with a page, got 404 /index.csr.html']);
    });

    it('review of chore/deploy, HIGH 3: the API proxy must stay forced and signed', () => {
        const unsigned = REDIRECTS.map(rule => (rule.from === '/api/*' ? { ...rule, signed: undefined } : rule));
        assert.deepEqual(checkBuild(root, ROUTES, unsigned), [
            '/api/*: must be signed with API_SIGNATURE_TOKEN (signed = "API_SIGNATURE_TOKEN")',
        ]);
    });

    it('allows exactly the inline scripts a browser runs, by hash', () => {
        const { csp } = netlifyFiles(root, REDIRECTS);
        assert.match(csp, /script-src 'self' [^;]*/);
        assert.ok(csp.includes(sha(START_UP)));
        assert.ok(csp.includes(sha('replay()')));
        assert.ok(!csp.includes(sha('{}')), 'the JSON state script is data, not script');
        assert.ok(!/script-src[^;]*unsafe-inline/.test(csp));
    });

    it('production 2026-12-07: every HTML file is no-cache with a max-age the service worker reads; addresses and the worker files stay no-cache', () => {
        const rules = parseHeaders(netlifyFiles(root, REDIRECTS).headers);
        const cacheOf = path => headersForPath(path, rules)['cache-control'];
        for (const file of ['/index.html', '/index.csr.html', '/search/index.html', '/privacy/index.html']) {
            assert.equal(cacheOf(file), 'no-cache, max-age=31536000', file);
        }
        for (const path of ['/', '/search', '/privacy/', '/ngsw.json', '/ngsw-worker.js', '/favicon.ico']) {
            assert.equal(cacheOf(path), 'no-cache', path);
        }
        assert.equal(cacheOf('/main-ABCD1234.js'), 'public, max-age=31536000, immutable');
    });

    it('the repository netlify.toml proxies /api/* to Render, signed', () => {
        const got = resolvePath('/api/v1/sync/changes', { files: new Set(), redirects: REDIRECTS });
        assert.deepEqual(got, { status: 200, proxy: 'https://nasa-images-api-131p.onrender.com/api/v1/sync/changes' });
        assert.equal(REDIRECTS[0]?.signed, 'API_SIGNATURE_TOKEN');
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

describe('netlify-build: the last step of the Netlify build (review of chore/deploy, CRITICAL 2)', () => {
    let root;
    before(() => {
        root = fakeBuild();
    });
    after(() => rmSync(root, { recursive: true, force: true }));

    const build = dir => spawnSync(process.execPath, [BUILD_STEP, dir], { encoding: 'utf8' });

    it('writes _headers and passes on a sound build', () => {
        const run = build(root);
        assert.equal(run.status, 0, run.stderr);
        assert.match(run.stdout, /_headers written/);
    });

    it('fails the build — so Netlify publishes nothing — when index.csr.html is missing', () => {
        const broken = mkdtempSync(join(tmpdir(), 'netlify-broken-'));
        try {
            cpSync(root, broken, { recursive: true });
            unlinkSync(join(broken, 'index.csr.html'));
            const run = build(broken);
            assert.equal(run.status, 1);
            assert.match(run.stderr, /the build has no \/index\.csr\.html/);
            assert.match(run.stderr, /failing the deploy/);
        } finally {
            rmSync(broken, { recursive: true, force: true });
        }
    });

    it('fails the build when the publish folder has a _redirects file, which would run before netlify.toml', () => {
        const broken = mkdtempSync(join(tmpdir(), 'netlify-broken-'));
        try {
            cpSync(root, broken, { recursive: true });
            writeFileSync(join(broken, '_redirects'), '/api/*  https://elsewhere.example/api/:splat  200!\n');
            const run = build(broken);
            assert.equal(run.status, 1);
            assert.match(run.stderr, /_redirects file/);
        } finally {
            rmSync(broken, { recursive: true, force: true });
        }
    });
});

describe('netlify-rules: the model of Netlify', () => {
    it('reads the [[redirects]] of a netlify.toml, in order, and refuses a line it cannot read', () => {
        const toml = [
            '[build]',
            '  command = "x"',
            '[[redirects]]  # the API',
            '  from = "/api/*"',
            '  to = "https://api.example/api/:splat"',
            '  status = 200',
            '  force = true',
            '  signed = "API_SIGNATURE_TOKEN"',
            '[[redirects]]',
            '  from = "/*"',
            '  to = "/index.csr.html"',
            '  status = 404',
        ].join('\n');
        assert.deepEqual(parseTomlRedirects(toml), [
            {
                from: '/api/*',
                to: 'https://api.example/api/:splat',
                status: 200,
                force: true,
                signed: 'API_SIGNATURE_TOKEN',
            },
            { from: '/*', to: '/index.csr.html', status: 404, force: false },
        ]);
        assert.throws(() => parseTomlRedirects('[[redirects]]\n  headers = {X-A = "1"}'), /cannot read/);
        assert.throws(() => parseTomlRedirects('[[redirects]]\n  from = "/a"'), /needs from, to and status/);
    });

    const site = {
        files: new Set(['/index.html', '/a.js', '/docs/index.html']),
        redirects: [
            { from: '/forced', to: '/a.js', status: 200, force: true },
            { from: '/docs', to: '/index.html', status: 200, force: false },
            { from: '/*', to: '/index.html', status: 404, force: false },
        ],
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
