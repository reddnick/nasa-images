import {
    createServer,
    type IncomingHttpHeaders,
    type IncomingMessage,
    type Server,
    type ServerResponse,
} from 'node:http';

import { FetchNasaAssetSource } from './nasa-asset-source.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

interface LocalServer {
    readonly url: (path: string) => URL;
    readonly requests: { readonly path: string; readonly headers: IncomingHttpHeaders; readonly method: string }[];
    close(): Promise<void>;
}

/** A local stand-in for the NASA asset host — the tests never reach the real one. */
async function localServer(handler: Handler): Promise<LocalServer> {
    const requests: LocalServer['requests'] = [];
    const server: Server = createServer((req, res) => {
        requests.push({ path: req.url ?? '', headers: req.headers, method: req.method ?? '' });
        handler(req, res);
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('the local server has no port');
    const { port } = address;
    return {
        url: path => new URL(path, `http://127.0.0.1:${port}`),
        requests,
        close: () =>
            new Promise<void>(resolve => {
                server.closeAllConnections();
                server.close(() => resolve());
            }),
    };
}

const MAX_BYTES = 1024;
const IMAGE_PATH = '/image/PIA1/PIA1~thumb.jpg';

describe('FetchNasaAssetSource', () => {
    let server: LocalServer | undefined;

    afterEach(async () => {
        await server?.close();
        server = undefined;
    });

    function source(timeoutMs = 2000): FetchNasaAssetSource {
        return new FetchNasaAssetSource({ timeoutMs, maxBytes: MAX_BYTES });
    }

    it('FR-011: returns the bytes and the type of an image', async () => {
        const image = Buffer.from('fake jpeg bytes');
        server = await localServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': image.length }).end(image);
        });

        const result = await source().fetch(server.url(IMAGE_PATH));

        expect(result).toEqual({ kind: 'ok', contentType: 'image/jpeg', bytes: new Uint8Array(image) });
    });

    it('FR-011: asks for an image with a plain GET — no cookies, no client headers', async () => {
        server = await localServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'image/png' }).end('x');
        });

        await source().fetch(server.url(IMAGE_PATH));

        expect(server.requests).toHaveLength(1);
        const [request] = server.requests;
        expect(request?.method).toBe('GET');
        expect(request?.path).toBe(IMAGE_PATH);
        expect(request?.headers.accept).toBe('image/*');
        expect(request?.headers.cookie).toBeUndefined();
        expect(request?.headers.authorization).toBeUndefined();
        expect(request?.headers.origin).toBeUndefined();
        expect(request?.headers.referer).toBeUndefined();
    });

    it('FR-011: accepts an image of exactly the largest size', async () => {
        server = await localServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'image/gif' }).end(Buffer.alloc(MAX_BYTES, 1));
        });

        const result = await source().fetch(server.url(IMAGE_PATH));

        expect(result.kind).toBe('ok');
        expect(result.kind === 'ok' ? result.bytes.byteLength : 0).toBe(MAX_BYTES);
    });

    it('FR-011: refuses a Content-Length over the limit before reading the body', async () => {
        server = await localServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': MAX_BYTES + 1 });
            // Only the headers: a source that waited for the body would time out instead.
            res.flushHeaders();
        });

        await expect(source().fetch(server.url(IMAGE_PATH))).resolves.toEqual({ kind: 'too-large' });
    });

    it('FR-011: without a Content-Length, stops reading the moment the body passes the limit', async () => {
        let written = 0;
        server = await localServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'image/jpeg' });
            // An endless body: the source must cut it off, not wait for its end or the timeout.
            const timer = setInterval(() => {
                written += 512;
                res.write(Buffer.alloc(512, 2));
            }, 5);
            res.on('close', () => clearInterval(timer));
        });

        await expect(source(10_000).fetch(server.url(IMAGE_PATH))).resolves.toEqual({ kind: 'too-large' });
        expect(written).toBeLessThan(100 * MAX_BYTES);
    });

    it('FR-011: never follows a redirect, so it cannot leave the allowed host', async () => {
        server = await localServer((req, res) => {
            if (req.url === '/elsewhere') res.writeHead(200, { 'Content-Type': 'image/jpeg' }).end('x');
            else res.writeHead(302, { Location: '/elsewhere' }).end();
        });

        const result = await source().fetch(server.url(IMAGE_PATH));

        expect(result).toEqual({ kind: 'failed', stage: 'request' });
        expect(server.requests.map(r => r.path)).toEqual([IMAGE_PATH]);
    });

    it.each([403, 404, 500, 503])('FR-011: reports an upstream %i by its status', async status => {
        server = await localServer((_req, res) => {
            res.writeHead(status, { 'Content-Type': 'application/xml' }).end('<Error/>');
        });

        await expect(source().fetch(server.url(IMAGE_PATH))).resolves.toEqual({ kind: 'status', status });
    });

    it('FR-011: times out when no answer comes', async () => {
        server = await localServer(() => {
            // never answers
        });

        await expect(source(100).fetch(server.url(IMAGE_PATH))).resolves.toEqual({ kind: 'timeout' });
    });

    it('FR-011: times out when the body stalls after the headers', async () => {
        server = await localServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': 100 });
            res.write(Buffer.alloc(10));
        });

        await expect(source(150).fetch(server.url(IMAGE_PATH))).resolves.toEqual({ kind: 'timeout' });
    });

    it('FR-011: reports a body cut short as failed', async () => {
        server = await localServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': 100 });
            res.write(Buffer.alloc(10), () => res.destroy());
        });

        await expect(source().fetch(server.url(IMAGE_PATH))).resolves.toEqual({ kind: 'failed', stage: 'body' });
    });

    it('FR-011: reports a host that refuses the connection as failed', async () => {
        server = await localServer(() => undefined);
        const url = server.url(IMAGE_PATH);
        await server.close();
        server = undefined;

        await expect(source().fetch(url)).resolves.toEqual({ kind: 'failed', stage: 'request' });
    });

    it('review 2026-12-05: stops at once when the client goes away, waiting for headers or reading the body', async () => {
        server = await localServer((req, res) => {
            if (req.url === '/body') {
                res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': 100 });
                res.write(Buffer.alloc(10));
            }
            // '/headers' never answers
        });
        for (const path of ['/headers', '/body']) {
            const client = new AbortController();
            const fetching = source(10_000).fetch(server.url(path), client.signal);
            setTimeout(() => client.abort(), 50);

            await expect(fetching, path).resolves.toEqual({ kind: 'aborted' });
        }
    });
});
