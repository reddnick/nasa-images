import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { PAGE_CACHE, startBuildsServer } from './serve-builds.mts';

interface Received {
    readonly method: string;
    readonly url: string;
    readonly headers: IncomingHttpHeaders;
    readonly body: string;
}

function urlOf(server: Server): string {
    const address = server.address();
    return `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`;
}

function listening(server: Server): Promise<string> {
    return new Promise(resolve => {
        if (server.listening) resolve(urlOf(server));
        else server.once('listening', () => resolve(urlOf(server)));
    });
}

function close(server: Server): Promise<void> {
    return new Promise(resolve => {
        server.close(() => resolve());
        server.closeAllConnections();
    });
}

/** Two tiny builds on disk, as `build-pair.mts` leaves them. */
function builds(): string {
    const root = mkdtempSync(join(tmpdir(), 'serve-builds-'));
    for (const name of ['a', 'b']) {
        mkdirSync(join(root, name));
        writeFileSync(join(root, name, 'index.csr.html'), `<p>build ${name}</p>`);
        writeFileSync(join(root, name, 'main-ABCD1234.js'), `console.log('${name}');`);
        writeFileSync(join(root, name, 'ngsw.json'), '{}');
    }
    return root;
}

describe('serve-builds (platform/pwa QA, owner 2026-12-06: "Yes, add the proxy to the test server")', () => {
    const received: Received[] = [];
    let upstream: Server;
    let upstreamUrl: string;
    let root: string;

    before(async () => {
        root = builds();
        upstream = createServer((request, response) => {
            const chunks: Buffer[] = [];
            request.on('data', (chunk: Buffer) => chunks.push(chunk));
            request.on('end', () => {
                received.push({
                    method: request.method ?? '',
                    url: request.url ?? '',
                    headers: request.headers,
                    body: Buffer.concat(chunks).toString('utf8'),
                });
                response.writeHead(201, {
                    'content-type': 'application/json',
                    'set-cookie': ['session=abc; Path=/; HttpOnly; SameSite=Strict'],
                    'cache-control': 'no-store',
                });
                response.end('{"data":{"id":"a1"}}');
            });
        }).listen(0, '127.0.0.1');
        upstreamUrl = await listening(upstream);
    });

    after(async () => {
        await close(upstream);
        rmSync(root, { recursive: true, force: true });
    });

    it('with API_PROXY_TARGET, /api requests reach the API whole — method, cookie, body, origin — and its answer comes back whole', async () => {
        const server = startBuildsServer({ port: 0, root, apiTarget: upstreamUrl });
        const base = await listening(server);
        try {
            const response = await fetch(`${base}/api/v1/sessions?x=1`, {
                method: 'POST',
                headers: { cookie: 'session=old', 'content-type': 'application/json', origin: base },
                body: '{"email":"ann@example.com"}',
            });
            assert.equal(response.status, 201);
            assert.deepEqual(response.headers.getSetCookie(), ['session=abc; Path=/; HttpOnly; SameSite=Strict']);
            assert.equal(response.headers.get('cache-control'), 'no-store');
            assert.equal(await response.text(), '{"data":{"id":"a1"}}');

            const last = received.at(-1);
            assert.equal(last?.method, 'POST');
            assert.equal(last?.url, '/api/v1/sessions?x=1');
            assert.equal(last?.headers.cookie, 'session=old');
            assert.equal(last?.headers.origin, base);
            assert.equal(last?.headers.host, new URL(base).host);
            assert.equal(last?.body, '{"email":"ann@example.com"}');
        } finally {
            await close(server);
        }
    });

    it('without API_PROXY_TARGET, /api answers 503 as the Playwright suite expects (it mocks the API)', async () => {
        const server = startBuildsServer({ port: 0, root });
        const base = await listening(server);
        try {
            const response = await fetch(`${base}/api/v1/accounts/me`);
            assert.equal(response.status, 503);
        } finally {
            await close(server);
        }
    });

    it('/__build/down drops the API too; /__build/b serves build B', async () => {
        const server = startBuildsServer({ port: 0, root, apiTarget: upstreamUrl });
        const base = await listening(server);
        try {
            assert.equal(await (await fetch(`${base}/`)).text(), '<p>build a</p>');
            await fetch(`${base}/__build/down`);
            await assert.rejects(fetch(`${base}/api/v1/accounts/me`));
            await assert.rejects(fetch(`${base}/`));
            await fetch(`${base}/__build/b`);
            assert.equal(await (await fetch(`${base}/search`)).text(), '<p>build b</p>');
        } finally {
            await close(server);
        }
    });

    it('/__html/netlify ends every HTML answer with a Netlify-like badge that differs per answer; other files and /__html/plain stay untouched', async () => {
        const server = startBuildsServer({ port: 0, root });
        const base = await listening(server);
        try {
            assert.equal(await (await fetch(`${base}/__html/netlify`)).text(), 'netlify');
            const first = await (await fetch(`${base}/index.csr.html`)).text();
            const second = await (await fetch(`${base}/search`, { headers: { accept: '*/*' } })).text();
            assert.match(first, /^<p>build a<\/p>\n<!-- Netlify hosting facts/);
            assert.match(first, /<script async src="\/\.netlify\/scripts\/hud\?variant=public"/);
            assert.match(second, /^<p>build a<\/p>\n<!-- Netlify/);
            assert.notEqual(first.slice('<p>build a</p>'.length), second.slice('<p>build a</p>'.length));
            assert.equal(await (await fetch(`${base}/main-ABCD1234.js`)).text(), "console.log('a');");
            assert.equal(await (await fetch(`${base}/ngsw.json`)).text(), '{}');
            const hud = await fetch(`${base}/.netlify/scripts/hud?variant=public`);
            assert.equal(hud.status, 200);
            assert.match(hud.headers.get('content-type') ?? '', /javascript/);

            assert.equal(await (await fetch(`${base}/__html/plain`)).text(), 'plain');
            assert.equal(await (await fetch(`${base}/index.csr.html`)).text(), '<p>build a</p>');
        } finally {
            await close(server);
        }
    });

    it('caches as the Netlify _headers do: HTML no-cache with the max-age the worker reads, hashed files a year, the rest no-cache', async () => {
        const server = startBuildsServer({ port: 0, root });
        const base = await listening(server);
        try {
            assert.equal((await fetch(`${base}/index.csr.html`)).headers.get('cache-control'), PAGE_CACHE);
            assert.equal(PAGE_CACHE, 'no-cache, max-age=31536000');
            assert.equal(
                (await fetch(`${base}/main-ABCD1234.js`)).headers.get('cache-control'),
                'public, max-age=31536000, immutable',
            );
            assert.equal((await fetch(`${base}/ngsw.json`)).headers.get('cache-control'), 'no-cache');
        } finally {
            await close(server);
        }
    });
});
