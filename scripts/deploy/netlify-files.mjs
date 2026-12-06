// Netlify's `_headers` for the web app's production build (docs/deploy.md), written by
// `netlify-build.mjs` as the last step of the Netlify build, after `pnpm --filter web build`,
// because what it holds is known only then: which files carry a content hash (cached for a
// year), and the hashes of the inline scripts the build put into the HTML (the CSP's `script-src`).
//
// The routes are not generated: they live in netlify.toml, because the `/api/*` proxy must be a
// signed proxy redirect, which only netlify.toml supports, and `_redirects` rules would run before
// it (docs/specs/auth/accounts/plan.md «Source address behind Netlify»). So this script never
// writes a `_redirects` file, and the check refuses a build that has one.
//
// The caching mirrors the local servers the e2e suites use (apps/web/e2e/perf/serve-dist.mts,
// apps/web/e2e/pwa/serve-builds.mts): `no-cache` for HTML and the service worker's files,
// `immutable` for hashed files. An HTML file also carries a `max-age` for the service worker
// (PAGE_CACHE below).
//
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Angular's output hashing names files `<name>-<HASH>.<ext>` (the rule serve-dist.mts uses). */
export const HASHED_FILE = /-[\w-]{8}\.\w+$/;

/** Hosts the app talks to besides its own origin (ADR-0003: the NASA Image and Video Library). */
export const NASA_API_ORIGIN = 'https://images-api.nasa.gov';
export const NASA_ASSET_ORIGIN = 'https://images-assets.nasa.gov';

const SECURITY_HEADERS = {
    // A year, without includeSubDomains or preload: the site does not own the other hosts of
    // netlify.app or of a custom domain (the API's helmet setting says the same).
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

const NO_CACHE = 'no-cache';
/**
 * HTML files (production 2026-12-07; docs/specs/platform/pwa/plan.md «Service worker»). Netlify's
 * free plan appends its badge to every HTML answer, so `ngsw.json` lists the pages without a hash
 * (apps/web/scripts/ngsw-unhashed-pages.mts), and the Angular worker revalidates an unhashed file
 * that its `Cache-Control` calls stale, into the version that already holds it — a newer
 * deployment's page over the old version's scripts. The worker reads only `max-age`, so this
 * value keeps each version's pages as it installed them; browsers and caches still revalidate
 * on every use because of `no-cache` (RFC 9111 §5.2.2.4).
 */
export const PAGE_CACHE = 'no-cache, max-age=31536000';
const IMMUTABLE = 'public, max-age=31536000, immutable';

/** Every file under `root`, as the URL path it is served at (`/search/index.html`). */
export function listFiles(root) {
    return readdirSync(root, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => '/' + relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .sort();
}

/** The addresses of the prebuilt pages other than `/`: `/search` for `/search/index.html`. */
export function prebuiltPages(files) {
    return files
        .filter(file => /^\/[^/]+(\/[^/]+)*\/index\.html$/.test(file))
        .map(file => file.slice(0, -'/index.html'.length))
        .sort();
}

/**
 * `sha256-…` of each inline script a browser runs: no `src`, and no type or a JavaScript one —
 * `<script type="application/json">` (Angular's transfer state) is data, outside the CSP.
 */
export function inlineScriptHashes(html) {
    const hashes = [];
    for (const match of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
        const attributes = match[1] ?? '';
        if (/\ssrc\s*=/i.test(attributes)) continue;
        const type = /\stype\s*=\s*["']?([^"'\s>]+)/i.exec(attributes)?.[1]?.toLowerCase();
        if (type !== undefined && type !== 'text/javascript' && type !== 'module') continue;
        hashes.push(
            `'sha256-${createHash('sha256')
                .update(match[2] ?? '')
                .digest('base64')}'`,
        );
    }
    return hashes;
}

/**
 * The page's Content-Security-Policy. Scripts: own files and the build's inline scripts by hash
 * (no 'unsafe-inline'). Styles keep 'unsafe-inline': Angular adds component styles as `<style>`
 * elements at run time and Material sets inline styles, with no nonce on a static host.
 * Images: NASA thumbnails, and `blob:` for images saved for offline use (platform/pwa).
 * Connections: the NASA search API and asset host (the service worker fetches thumbnails on the
 * page's behalf), and the own origin for `/api` and the image proxy.
 */
export function contentSecurityPolicy(scriptHashes) {
    const unique = [...new Set(scriptHashes)].sort();
    return [
        "default-src 'self'",
        `script-src 'self' ${unique.join(' ')}`.trim(),
        "style-src 'self' 'unsafe-inline'",
        `img-src 'self' data: blob: ${NASA_ASSET_ORIGIN}`,
        `connect-src 'self' ${NASA_API_ORIGIN} ${NASA_ASSET_ORIGIN}`,
        "font-src 'self'",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
}

function block(path, headers) {
    return [path, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`)].join('\n');
}

/**
 * `_headers`: the security headers and the CSP on every path; `Cache-Control` on exactly one rule per
 * path (Netlify joins the values of a header set by several matching rules): a year for each hashed
 * file, PAGE_CACHE for each HTML file, `no-cache` for every other file and for each page address
 * (`addresses`: `/` and the `from` of every netlify.toml rule that serves a page — the worker never
 * stores those).
 */
export function headersFile({ files, addresses, csp }) {
    const hashed = files.filter(file => HASHED_FILE.test(file));
    const pages = files.filter(file => !HASHED_FILE.test(file) && file.endsWith('.html'));
    const fresh = files.filter(file => !HASHED_FILE.test(file) && !file.endsWith('.html') && !file.startsWith('/_'));
    const blocks = [
        '# Generated by scripts/deploy/netlify-files.mjs during the Netlify build. Do not edit.',
        block('/*', { ...SECURITY_HEADERS, 'Content-Security-Policy': csp }),
        ...hashed.map(file => block(file, { 'Cache-Control': IMMUTABLE })),
        ...pages.map(file => block(file, { 'Cache-Control': PAGE_CACHE })),
        ...[...new Set([...fresh, '/', ...addresses].filter(path => !pages.includes(path)))].map(path =>
            block(path, { 'Cache-Control': NO_CACHE }),
        ),
    ];
    return `${blocks.join('\n')}\n`;
}

/** The `from` of each redirect that serves an HTML page of the build (not the proxy, not the 404 page). */
export function pageAddresses(redirects) {
    return redirects.filter(rule => rule.status === 200 && rule.to.endsWith('.html')).map(rule => rule.from);
}

/** `_headers` for the build in `root`, given netlify.toml's redirects; with the CSP it holds. */
export function netlifyFiles(root, redirects) {
    const files = listFiles(root).filter(file => file !== '/_headers');
    const html = files.filter(file => file.endsWith('.html'));
    const hashes = html.flatMap(file => inlineScriptHashes(readFileSync(join(root, file), 'utf8')));
    const csp = contentSecurityPolicy(hashes);
    return { headers: headersFile({ files, addresses: pageAddresses(redirects), csp }), csp };
}
