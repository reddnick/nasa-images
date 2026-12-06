/**
 * Serves one of the two PWA builds (`dist/pwa/a`, `dist/pwa/b`) over plain HTTP on 127.0.0.1 — `localhost`
 * is a secure context, so the worker registers without a certificate. `/__build/a` or `/__build/b` (a `__`
 * path, outside the worker's navigation URLs) switches which build every later request gets: a release.
 * `/__build/down` drops every other request with no answer, the API's included — the network gone, for
 * browsers whose offline emulation also cuts off the worker (Firefox). Each prebuilt page is served for its
 * address, `index.csr.html` for any other path, and a missing asset is a 404. Files are read on each request.
 * Caching follows the Netlify `_headers` (scripts/deploy/netlify-files.mjs): a year for hashed files, HTML
 * `no-cache` with a `max-age` the service worker reads (plan «Service worker»), `no-cache` for the rest.
 *
 * `/__html/netlify` makes every later HTML answer end the way Netlify's free plan ends it (the "Powered by
 * Netlify" badge: a comment and a script after `</html>`), with a value that changes on every answer, as
 * Netlify's request id would; `/__html/plain` stops it. The badge's script is an empty one here.
 *
 * `/api/*`: with `API_PROXY_TARGET` set (owner 2026-12-06: "Yes, add the proxy to the test server", for
 * the black-box QA against the real API), forwarded there as it is — method, headers with the cookie and
 * the origin, body; the answer comes back as it is, `Set-Cookie` included — like `proxy.conf.mjs` under
 * `ng serve`, so the session cookie stays host-only on this origin. Without it, 503: the Playwright suite
 * mocks the API in the browser.
 *
 *   [API_PROXY_TARGET=http://localhost:3000] node e2e/pwa/serve-builds.mts [port]
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import {
    createServer,
    type IncomingMessage,
    request as httpRequest,
    type Server,
    type ServerResponse,
} from 'node:http';
import { extname, join, resolve } from 'node:path';

const TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.ico': 'image/x-icon',
    '.txt': 'text/plain; charset=utf-8',
};

/** HTML: browsers revalidate it on every use (`no-cache`); the service worker keeps it for a year (`max-age`). */
export const PAGE_CACHE = 'no-cache, max-age=31536000';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const HASHED_FILE = /-[\w-]{8}\.\w+$/;

/**
 * What Netlify's free plan appends to every HTML answer after `</html>` (seen on the live site, 2026-12-07):
 * a comment and the badge's script. `id` stands for the parts that differ between answers and sites.
 */
export function netlifyBadgeSnippet(id: string): string {
    return (
        `\n<!-- Netlify hosting facts for this site (request ${id}) -->` +
        `<script async src="/.netlify/scripts/hud?variant=public" data-nf-variant="public" data-netlify-site-id="${id}" data-account-tier="free"></script>`
    );
}

export interface BuildsServerOptions {
    /** `0` picks a free port. */
    readonly port: number;
    /** The folder holding `a/` and `b/`. */
    readonly root: string;
    /** Where `/api/*` goes, e.g. `http://localhost:3000`; absent, `/api/*` answers 503. */
    readonly apiTarget?: string;
}

function fileFor(root: string, path: string, build: 'a' | 'b'): string | null {
    const base = join(root, build);
    const direct = join(base, path);
    if (existsSync(direct) && statSync(direct).isFile()) return direct;
    const page = join(base, path.replace(/\/$/, ''), 'index.html');
    if (existsSync(page)) return page;
    return extname(path) === '' ? join(base, 'index.csr.html') : null;
}

/** One request to the API, passed through unchanged both ways (no origin or host rewrite). */
function forward(request: IncomingMessage, response: ServerResponse, target: URL): void {
    const upstream = httpRequest(
        {
            protocol: target.protocol,
            hostname: target.hostname,
            port: target.port,
            method: request.method,
            path: request.url,
            headers: request.headers,
        },
        answer => {
            response.writeHead(answer.statusCode ?? 502, answer.headers);
            answer.pipe(response);
        },
    );
    upstream.on('error', () => {
        if (response.headersSent) response.destroy();
        else
            response
                .writeHead(502, { 'content-type': 'application/json' })
                .end('{"error":{"code":"proxy.unreachable"}}');
    });
    request.pipe(upstream);
}

export function startBuildsServer({ port, root, apiTarget }: BuildsServerOptions): Server {
    if (!existsSync(join(root, 'a', 'index.csr.html'))) {
        throw new Error(`no build in ${root}/a — run node e2e/pwa/build-pair.mts first`);
    }
    const api = apiTarget ? new URL(apiTarget) : null;
    let current: 'a' | 'b' | 'down' = 'a';
    let html: 'plain' | 'netlify' = 'plain';
    let answers = 0;

    return createServer((request, response) => {
        const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
        const switched = /^\/__build\/(a|b|down)$/.exec(path);
        if (switched) {
            current = switched[1] === 'b' ? 'b' : switched[1] === 'down' ? 'down' : 'a';
            response.writeHead(200, { 'content-type': 'text/plain' }).end(current);
            return;
        }
        const htmlMode = /^\/__html\/(plain|netlify)$/.exec(path);
        if (htmlMode) {
            html = htmlMode[1] === 'netlify' ? 'netlify' : 'plain';
            response.writeHead(200, { 'content-type': 'text/plain' }).end(html);
            return;
        }
        // Before the API: "down" is the network gone, for the app's files and its API alike.
        if (current === 'down') {
            request.socket.destroy();
            return;
        }
        if (path.startsWith('/api/')) {
            if (api) forward(request, response, api);
            else response.writeHead(503, { 'content-type': 'application/json' }).end('{"error":{"code":"unmocked"}}');
            return;
        }
        if (path === '/.netlify/scripts/hud') {
            response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
            response.end('');
            return;
        }
        const file = fileFor(root, path, current);
        if (!file) {
            response.writeHead(404).end();
            return;
        }
        const isHtml = extname(file) === '.html';
        const body = readFileSync(file);
        answers += 1;
        response
            .writeHead(200, {
                'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
                'cache-control': HASHED_FILE.test(file) ? IMMUTABLE : isHtml ? PAGE_CACHE : 'no-cache',
            })
            .end(
                isHtml && html === 'netlify'
                    ? Buffer.concat([body, Buffer.from(netlifyBadgeSnippet(`${Date.now()}-${answers}`))])
                    : body,
            );
    }).listen(port, '127.0.0.1');
}

if (import.meta.main) {
    startBuildsServer({
        port: Number(process.argv[2] ?? 4500),
        root: resolve(import.meta.dirname, '../../dist/pwa'),
        ...(process.env['API_PROXY_TARGET'] ? { apiTarget: process.env['API_PROXY_TARGET'] } : {}),
    });
}
