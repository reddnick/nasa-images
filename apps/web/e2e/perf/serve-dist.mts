/**
 * Serves the production build (`dist/web/browser`) as a CDN would, for the
 * first-page measurement (`first-page.perf-spec.ts`) and the prebuilt-page
 * checks (`playwright.prebuilt.config.ts`): HTTPS with HTTP/2, every text
 * file brotli-compressed once at start-up (quality 11), hashed files
 * immutable, HTML `no-cache`. Each prebuilt page is served for its address
 * (`/`, `/search`, `/search/`, `/privacy` → `<path>/index.html`) and every
 * other path gets `index.csr.html` — or `index.html` in a build without
 * prerender (platform/prerender plan «Build and server rendering»).
 * `/api/*` is unreachable — the socket closes with no answer — as with a
 * static host and no API.
 *
 * Run by Playwright's `webServer` (`playwright.first-page.config.ts`):
 * `node e2e/perf/serve-dist.mts [port] [folder]` (a second build to compare
 * against, e.g. the `csr` one copied aside). The certificate is self-signed for
 * localhost, made with `openssl` into a temporary folder.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { constants, createSecureServer, Http2ServerRequest, Http2ServerResponse } from 'node:http2';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { brotliCompressSync, constants as zlib } from 'node:zlib';

const PORT = Number(process.argv[2] ?? 4400);
const ROOT = resolve(process.argv[3] ?? resolve(import.meta.dirname, '../../dist/web/browser'));

const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.txt': 'text/plain; charset=utf-8',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webmanifest': 'application/manifest+json',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg', '.webmanifest', '.ico']);

interface Asset {
    readonly type: string;
    readonly raw: Buffer;
    readonly br: Buffer | null;
    readonly immutable: boolean;
}

function load(): Map<string, Asset> {
    const assets = new Map<string, Asset>();
    for (const entry of readdirSync(ROOT, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const ext = extname(entry.name);
        const raw = readFileSync(path);
        const br = COMPRESSIBLE.has(ext)
            ? brotliCompressSync(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11 } })
            : null;
        const url =
            '/' +
            path
                .slice(ROOT.length + 1)
                .split('\\')
                .join('/');
        // Angular's output hashing names files `<name>-<HASH>.<ext>`; only the HTML pages must be revalidated.
        assets.set(url, {
            type: TYPES[ext] ?? 'application/octet-stream',
            raw,
            br,
            immutable: /-[\w-]{8}\.\w+$/.test(url),
        });
    }
    return assets;
}

function certificate(): { key: Buffer; cert: Buffer } {
    const dir = mkdtempSync(join(tmpdir(), 'serve-dist-'));
    try {
        execFileSync(
            'openssl',
            ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost'].concat([
                '-keyout',
                join(dir, 'key.pem'),
                '-out',
                join(dir, 'cert.pem'),
            ]),
            { stdio: 'ignore' },
        );
        return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const assets = load();
const loadedFallback = assets.get('/index.csr.html') ?? assets.get('/index.html');
if (!loadedFallback) throw new Error(`no index.csr.html or index.html in ${ROOT} — run the production build first`);
const fallback: Asset = loadedFallback;

/** The file for an address: the file itself, a prebuilt page (directory format), or the client index. */
function assetFor(path: string): Asset {
    return assets.get(path) ?? assets.get(`${path.replace(/\/$/, '')}/index.html`) ?? fallback;
}

function respond(request: Http2ServerRequest, response: Http2ServerResponse): void {
    const path = decodeURIComponent(new URL(request.url, 'https://localhost').pathname);
    if (path.startsWith('/api/')) {
        // Unreachable: no status, no body — the browser sees a failed connection.
        // `stream` is absent on an HTTP/1.1 request (Playwright's readiness check speaks HTTP/1.1).
        if (request.httpVersion === '2.0') request.stream.close(constants.NGHTTP2_REFUSED_STREAM);
        else request.socket.destroy();
        return;
    }
    const asset = assetFor(path);
    const acceptsBrotli = /\bbr\b/.test(String(request.headers['accept-encoding'] ?? ''));
    const body = acceptsBrotli && asset.br ? asset.br : asset.raw;
    response.writeHead(200, {
        'content-type': asset.type,
        'content-length': body.length,
        'cache-control': asset.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        vary: 'accept-encoding',
        ...(body === asset.br ? { 'content-encoding': 'br' } : {}),
    });
    if (request.method === 'HEAD') response.end();
    else response.end(body);
}

createSecureServer({ ...certificate(), allowHTTP1: true }, respond).listen(PORT, () => {
    process.stdout.write(`serving ${ROOT} on https://localhost:${PORT} (HTTP/2, brotli)\n`);
});
