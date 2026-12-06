// Writes Netlify's `_redirects` and `_headers` into the web app's production build
// (docs/deploy.md). Runs as the last step of the Netlify build command (netlify.toml),
// after `pnpm --filter web build`, because three things are known only then:
//
// - the API's origin (`API_ORIGIN`, the Render service URL — a Netlify environment
//   variable, so it is not committed and needs no placeholder in the repository);
// - the prebuilt pages (each `<dir>/index.html` of the build);
// - the hashes of the inline scripts the build put into the HTML (the CSP's
//   `script-src`), and which files carry a content hash (cached for a year).
//
// The routing and caching mirror the local servers the e2e suites use
// (apps/web/e2e/perf/serve-dist.mts, apps/web/e2e/pwa/serve-builds.mts): a prebuilt
// page for its address with or without the trailing slash, `index.csr.html` for every
// other app route, a 404 for a missing file, `no-cache` for HTML and the service
// worker's files, `immutable` for hashed files. `/api/*` is proxied to Render on the
// same origin, so the host-only `SameSite=Strict` session cookie keeps working.
//
//   API_ORIGIN=https://nasa-images-api.onrender.com node scripts/deploy/netlify-files.mjs apps/web/dist/web/browser
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Angular's output hashing names files `<name>-<HASH>.<ext>` (the rule serve-dist.mts uses). */
export const HASHED_FILE = /-[\w-]{8}\.\w+$/;

/**
 * App routes rendered in the browser only (`index.csr.html`, 200). Keep in step with
 * apps/web/src/app/app.routes.ts; `scripts/deploy/check-netlify.mjs` fails when a
 * top-level route is neither here nor a prebuilt page. Any other address is the app's
 * "Page not found" (its `**` route), served from `index.csr.html` with a 404 status.
 */
export const CLIENT_ROUTES = ['/account', '/account/*'];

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

/** `https://name.onrender.com` → itself; anything but a bare https origin is refused. */
export function parseApiOrigin(value) {
    if (value === undefined || value.trim() === '') {
        throw new Error('API_ORIGIN is not set: the Render service URL, e.g. https://nasa-images-api.onrender.com');
    }
    let url;
    try {
        url = new URL(value.trim());
    } catch {
        throw new Error(`API_ORIGIN is not a URL: ${value}`);
    }
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
        throw new Error(`API_ORIGIN must be a bare https origin, e.g. https://nasa-images-api.onrender.com: ${value}`);
    }
    return url.origin;
}

/** `_redirects`: first match wins; `!` applies a rule even where a file exists. */
export function redirectsFile({ apiOrigin, pages }) {
    const lines = [
        '# Generated by scripts/deploy/netlify-files.mjs during the Netlify build. Do not edit.',
        '# The API on Render, proxied on this origin (the session cookie is host-only, SameSite=Strict).',
        `/api/*  ${apiOrigin}/api/:splat  200!`,
        '# Prebuilt pages, with and without the trailing slash.',
        ...pages.flatMap(page => [`${page}  ${page}/index.html  200!`, `${page}/  ${page}/index.html  200!`]),
        '# App routes rendered in the browser.',
        ...CLIENT_ROUTES.map(route => `${route}  /index.csr.html  200`),
        '# Anything else: the app\'s own "Page not found", with a 404 status - a missing file included.',
        '/*  /index.csr.html  404',
    ];
    return `${lines.join('\n')}\n`;
}

function block(path, headers) {
    return [path, ...Object.entries(headers).map(([name, value]) => `  ${name}: ${value}`)].join('\n');
}

/**
 * `_headers`: the security headers and the CSP on every path; `Cache-Control` on exactly one rule per
 * path (Netlify joins the values of a header set by several matching rules): a year for each hashed
 * file, `no-cache` for every other file and for each page address.
 */
export function headersFile({ files, pages, csp }) {
    const hashed = files.filter(file => HASHED_FILE.test(file));
    const fresh = files.filter(file => !HASHED_FILE.test(file) && !file.startsWith('/_'));
    const addresses = ['/', ...pages.flatMap(page => [page, `${page}/`]), ...CLIENT_ROUTES];
    const blocks = [
        '# Generated by scripts/deploy/netlify-files.mjs during the Netlify build. Do not edit.',
        block('/*', { ...SECURITY_HEADERS, 'Content-Security-Policy': csp }),
        ...hashed.map(file => block(file, { 'Cache-Control': IMMUTABLE })),
        ...[...fresh, ...addresses].map(path => block(path, { 'Cache-Control': NO_CACHE })),
    ];
    return `${blocks.join('\n')}\n`;
}

/** Both files' contents for the build in `root`. */
export function netlifyFiles(root, apiOrigin) {
    const files = listFiles(root).filter(file => file !== '/_redirects' && file !== '/_headers');
    const pages = prebuiltPages(files);
    const html = files.filter(file => file.endsWith('.html'));
    const hashes = html.flatMap(file => inlineScriptHashes(readFileSync(join(root, file), 'utf8')));
    const csp = contentSecurityPolicy(hashes);
    return {
        redirects: redirectsFile({ apiOrigin: parseApiOrigin(apiOrigin), pages }),
        headers: headersFile({ files, pages, csp }),
        pages,
        csp,
    };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const root = process.argv[2];
    if (root === undefined) {
        process.stderr.write('usage: API_ORIGIN=https://… node scripts/deploy/netlify-files.mjs <publish dir>\n');
        process.exit(2);
    }
    const { redirects, headers, pages, csp } = netlifyFiles(root, process.env['API_ORIGIN']);
    writeFileSync(join(root, '_redirects'), redirects);
    writeFileSync(join(root, '_headers'), headers);
    process.stdout.write(
        `netlify-files: _redirects (${pages.length} prebuilt page(s) besides /), _headers (CSP: ${csp.length} chars)\n`,
    );
}
