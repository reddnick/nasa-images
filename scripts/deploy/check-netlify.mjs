// Checks the Netlify rules — the redirects in netlify.toml and the `_headers` `netlify-files.mjs`
// writes — against a real production build of the web app: which file (and status) each address
// gets, the cache and security headers, the signed API proxy, and that every top-level app route
// and prebuilt page is served. Runs twice: inside the Netlify build (`netlify-build.mjs`, which
// fails the deploy on a problem) and in `pnpm verify` after `pnpm build`
// (`pnpm check:deploy`). The model of Netlify's behaviour is `netlify-rules.mjs`.
//
//   node scripts/deploy/check-netlify.mjs [publish dir]
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    HASHED_FILE,
    inlineScriptHashes,
    listFiles,
    netlifyFiles,
    PAGE_CACHE,
    prebuiltPages,
} from './netlify-files.mjs';
import { headersForPath, parseHeaders, parseTomlRedirects, resolvePath } from './netlify-rules.mjs';

const REPO = resolve(import.meta.dirname, '../..');
const DEFAULT_ROOT = join(REPO, 'apps/web/dist/web/browser');
const ROUTE_FILES = ['apps/web/src/app/app.routes.ts', 'apps/web/src/app/features/search/search.routes.ts'];
/** The Netlify environment variable whose value signs the API proxy (the API's EDGE_SIGNATURE_SECRET). */
export const SIGNATURE_VARIABLE = 'API_SIGNATURE_TOKEN';

const NO_CACHE = 'no-cache';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const SECURITY = ['strict-transport-security', 'x-content-type-options', 'referrer-policy', 'content-security-policy'];

/** The redirects of the repository's netlify.toml. */
export function readRedirects() {
    return parseTomlRedirects(readFileSync(join(REPO, 'netlify.toml'), 'utf8'));
}

/** Top-level paths of the app's routes (`path: 'account'`), from the route files. */
export function topLevelRoutes(sources) {
    const paths = new Set();
    for (const source of sources) {
        for (const match of source.matchAll(/path:\s*'([a-z0-9-]+)'/g)) paths.add(`/${match[1]}`);
    }
    return [...paths].sort();
}

/** Every failed expectation, as one line each; empty when the rules hold. */
export function checkBuild(root, routeSources, redirects) {
    const failures = [];
    const expect = (ok, message) => {
        if (!ok) failures.push(message);
    };
    const files = listFiles(root).filter(file => file !== '/_headers');
    const fileSet = new Set(files);
    // A `_redirects` file would run before netlify.toml's rules — the signed API proxy included.
    expect(!fileSet.has('/_redirects'), 'the build has a _redirects file: its rules would run before netlify.toml');
    for (const required of ['/index.html', '/index.csr.html', '/ngsw.json', '/ngsw-worker.js']) {
        expect(fileSet.has(required), `the build has no ${required}`);
    }
    const { headers, csp } = netlifyFiles(root, redirects);
    const site = { files: fileSet, redirects };
    const headerRules = parseHeaders(headers);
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

    // The API: one forced, signed proxy rule to a bare https origin, ahead of every catch-all.
    const api = redirects.filter(rule => rule.from === '/api/*');
    expect(api.length === 1, `netlify.toml: expected one /api/* rule, found ${api.length}`);
    const [proxy] = api;
    if (proxy !== undefined) {
        expect(
            /^https:\/\/[a-z0-9.-]+\/api\/:splat$/.test(proxy.to),
            `/api/*: expected https://<host>/api/:splat, got ${proxy.to}`,
        );
        expect(proxy.status === 200 && proxy.force === true, '/api/*: must be a forced 200 proxy');
        expect(
            proxy.signed === SIGNATURE_VARIABLE,
            `/api/*: must be signed with ${SIGNATURE_VARIABLE} (signed = "${SIGNATURE_VARIABLE}")`,
        );
        const got = resolvePath('/api/v1/accounts/me', site);
        expect(
            got.status === 200 && got.proxy === proxy.to.replace(':splat', 'v1/accounts/me'),
            `/api/v1/accounts/me: expected the proxy, got ${JSON.stringify(got)}`,
        );
    }
    // Prebuilt pages for their addresses, with or without the slash.
    serves('/', 200, '/index.html');
    for (const page of prebuiltPages(files)) {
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
        if (fileSet.has(file)) serves(file, 200, file);
    }
    // Top-level routes of the app are served with 200.
    for (const route of topLevelRoutes(routeSources)) {
        const got = resolvePath(route, site);
        expect(
            got.status === 200 && got.file !== null,
            `route ${route}: expected 200 with a page, got ${got.status} ${got.file}`,
        );
    }
    // Caching: a year for hashed files, revalidated for everything a new version replaces; the HTML
    // files with the max-age that keeps each worker version's pages its own (PAGE_CACHE).
    for (const file of hashed) cache(file, IMMUTABLE);
    for (const file of files.filter(path => path.endsWith('.html'))) cache(file, PAGE_CACHE);
    for (const path of [
        '/',
        '/search',
        '/search/',
        '/privacy',
        '/account/sign-in',
        '/ngsw.json',
        '/ngsw-worker.js',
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

/** `checkBuild` with the repository's route files and netlify.toml. */
export function checkRepoBuild(root) {
    if (!existsSync(root)) return [`no build at ${root}: run the production build first`];
    const routeSources = ROUTE_FILES.map(path => readFileSync(join(REPO, path), 'utf8'));
    return checkBuild(root, routeSources, readRedirects());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const root = resolve(process.argv[2] ?? DEFAULT_ROOT);
    const failures = checkRepoBuild(root);
    if (failures.length > 0) {
        for (const failure of failures) process.stderr.write(`check-netlify: ${failure}\n`);
        process.exit(1);
    }
    process.stdout.write(`check-netlify: ${root} — routes, caching, security headers and CSP hold\n`);
}
