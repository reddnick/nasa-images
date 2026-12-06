// Checks the Netlify rules `netlify-files.mjs` writes against a real production build of the web
// app: which file (and status) each address gets, the cache and security headers, the API proxy,
// and that every top-level app route is served. Runs in `pnpm verify` after `pnpm build`
// (`pnpm check:deploy`); the model of Netlify's behaviour is `netlify-rules.mjs`.
//
//   node scripts/deploy/check-netlify.mjs [publish dir]
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { HASHED_FILE, inlineScriptHashes, listFiles, netlifyFiles } from './netlify-files.mjs';
import { headersForPath, parseHeaders, parseRedirects, resolvePath } from './netlify-rules.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const DEFAULT_ROOT = join(REPO, 'apps/web/dist/web/browser');
/** Stands in for the Render URL, which only the Netlify build knows. */
const API_ORIGIN = 'https://api.example.invalid';

const NO_CACHE = 'no-cache';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const SECURITY = ['strict-transport-security', 'x-content-type-options', 'referrer-policy', 'content-security-policy'];

/** Top-level paths of the app's routes (`path: 'account'`), from the route files. */
export function topLevelRoutes(sources) {
    const paths = new Set();
    for (const source of sources) {
        for (const match of source.matchAll(/path:\s*'([a-z0-9-]+)'/g)) paths.add(`/${match[1]}`);
    }
    return [...paths].sort();
}

/** Every failed expectation, as one line each; empty when the rules hold. */
export function checkBuild(root, routeSources) {
    const files = listFiles(root).filter(file => file !== '/_redirects' && file !== '/_headers');
    const { redirects, headers, csp } = netlifyFiles(root, API_ORIGIN);
    const site = { files: new Set(files), redirects: parseRedirects(redirects) };
    const headerRules = parseHeaders(headers);
    const failures = [];
    const expect = (ok, message) => {
        if (!ok) failures.push(message);
    };
    const serves = (path, status, file) => {
        const got = resolvePath(path, site);
        expect(
            got.status === status && got.file === file,
            `${path}: expected ${status} ${file}, got ${got.status} ${got.file ?? got.proxy}`,
        );
    };
    const cache = (path, value) => {
        const got = headersForPath(path, headerRules)['cache-control'];
        expect(got === value, `${path}: expected Cache-Control "${value}", got "${got}"`);
    };

    // Prebuilt pages for their addresses, with or without the slash.
    serves('/', 200, '/index.html');
    for (const page of ['/search', '/privacy']) {
        serves(page, 200, `${page}/index.html`);
        serves(`${page}/`, 200, `${page}/index.html`);
    }
    // App routes in the browser; any other address is the app's 404 page; a missing file is a 404.
    for (const path of ['/account', '/account/', '/account/sign-in', '/account/sign-up']) {
        serves(path, 200, '/index.csr.html');
    }
    serves('/nope', 404, '/index.csr.html');
    for (const missing of ['/main-MISSING0.js', '/chunk-MISSING0.js', '/styles-MISSING0.css', '/media/none.png']) {
        expect(resolvePath(missing, site).status === 404, `${missing}: a missing file must be a 404`);
    }
    // Existing files are served as they are.
    const hashed = files.filter(file => HASHED_FILE.test(file));
    expect(
        hashed.some(file => file.startsWith('/main-')),
        'the build has no hashed main-*.js',
    );
    for (const file of [...hashed, '/ngsw.json', '/ngsw-worker.js', '/index.csr.html', '/favicon.ico']) {
        serves(file, 200, file);
    }
    // Top-level routes of the app are served with 200.
    for (const route of topLevelRoutes(routeSources)) {
        const got = resolvePath(route, site);
        expect(got.status === 200 && got.file !== null, `route ${route}: expected 200, got ${got.status}`);
    }
    // The API on the same origin.
    const api = resolvePath('/api/v1/accounts/me', site);
    expect(
        api.status === 200 && api.proxy === `${API_ORIGIN}/api/v1/accounts/me`,
        `/api/v1/accounts/me: expected a 200 proxy to ${API_ORIGIN}, got ${JSON.stringify(api)}`,
    );
    // Caching: a year for hashed files, revalidated for everything a new version replaces.
    for (const file of hashed) cache(file, IMMUTABLE);
    for (const path of [
        '/',
        '/index.html',
        '/index.csr.html',
        '/search',
        '/search/',
        '/search/index.html',
        '/privacy',
        '/privacy/index.html',
        '/account/sign-in',
        '/ngsw.json',
        '/ngsw-worker.js',
        '/safety-worker.js',
        '/favicon.ico',
    ]) {
        cache(path, NO_CACHE);
    }
    // Security headers everywhere, each set once.
    for (const path of ['/', '/search', '/account/sign-in', '/nope', hashed[0] ?? '/', '/ngsw-worker.js']) {
        const got = headersForPath(path, headerRules);
        for (const name of SECURITY) expect(got[name] !== undefined, `${path}: no ${name}`);
        expect(got['content-security-policy'] === csp, `${path}: the CSP is set more than once`);
    }
    // Every inline script of every page is allowed by hash, and nothing inline beyond them.
    for (const file of files.filter(path => path.endsWith('.html'))) {
        for (const hash of inlineScriptHashes(readFileSync(join(root, file), 'utf8'))) {
            expect(csp.includes(hash), `${file}: inline script ${hash} is not in the CSP`);
        }
    }
    expect(!/script-src[^;]*'unsafe-inline'/.test(csp), "the CSP's script-src allows 'unsafe-inline'");
    return failures;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const root = resolve(process.argv[2] ?? DEFAULT_ROOT);
    const routeSources = ['apps/web/src/app/app.routes.ts', 'apps/web/src/app/features/search/search.routes.ts'].map(
        path => readFileSync(join(REPO, path), 'utf8'),
    );
    const failures = checkBuild(root, routeSources);
    if (failures.length > 0) {
        for (const failure of failures) process.stderr.write(`check-netlify: ${failure}\n`);
        process.exit(1);
    }
    process.stdout.write(`check-netlify: ${root} — routes, caching, security headers and CSP hold\n`);
}
