import request from 'supertest';

import { createTestApp, newSource, type TestApp } from './support/test-app.js';

describe('General request throttle (e2e, FR-011 changed 2026-12-04)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp({ requestsPerMinute: 3 });
    });
    afterAll(() => t.close());

    it('one source gets the configured requests a minute on any route, then 429 with Retry-After in the envelope', async () => {
        const source = newSource();
        const server = t.app.getHttpServer();
        await request(server).get('/api/v1/health').set('X-Forwarded-For', source).expect(200);
        await request(server).get('/api/v1/accounts/me').set('X-Forwarded-For', source).expect(401);
        await request(server).get('/api/v1/nothing-here').set('X-Forwarded-For', source).expect(404);

        const res = await request(server).get('/api/v1/health').set('X-Forwarded-For', source);

        expect(res.status).toBe(429);
        expect(res.headers['retry-after']).toBe('60');
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.body).toEqual({
            error: {
                code: 'http.too-many-requests',
                message: 'Too many requests. Try again later.',
                details: { retryAfterSeconds: 60 },
            },
        });
        await request(server).get('/api/v1/health').set('X-Forwarded-For', newSource()).expect(200);
    });

    it('the minute passing lifts it', async () => {
        const source = newSource();
        const server = t.app.getHttpServer();
        for (let i = 0; i < 3; i++) await request(server).get('/api/v1/health').set('X-Forwarded-For', source);
        await request(server).get('/api/v1/health').set('X-Forwarded-For', source).expect(429);

        t.clock.advance(60_000);

        await request(server).get('/api/v1/health').set('X-Forwarded-For', source).expect(200);
    });

    it('FR-011 (changed 2026-12-04): sign-ups have no limit of their own — a sixth sign-up an hour is accepted', async () => {
        const big = await createTestApp();
        try {
            const source = newSource();
            for (let i = 0; i < 6; i++) {
                await request(big.app.getHttpServer())
                    .post('/api/v1/accounts')
                    .set('X-Forwarded-For', source)
                    .send({ email: `six-${i}-${Date.now()}@example.com`, password: 'a long unusual secret' })
                    .expect(201);
            }
        } finally {
            await big.close();
        }
    });

    describe('behind an edge proxy that names the visitor in a header (CLIENT_IP_HEADER, deploy 2026-12-06)', () => {
        let edge: TestApp;

        beforeAll(async () => {
            edge = await createTestApp({ requestsPerMinute: 2, clientIpHeader: 'x-nf-client-connection-ip' });
        });
        afterAll(() => edge.close());

        it('keys the limit on the header: one visitor behind the same proxy address is throttled alone', async () => {
            const server = edge.app.getHttpServer();
            const proxy = newSource();
            const visitor = newSource();
            const get = (client: string): request.Test =>
                request(server)
                    .get('/api/v1/health')
                    .set('X-Forwarded-For', proxy)
                    .set('x-nf-client-connection-ip', client);

            await get(visitor).expect(200);
            await get(visitor).expect(200);
            await get(visitor).expect(429);

            await get(newSource()).expect(200);
        });

        it('without the header, or with a value that is not an address, falls back to the trusted X-Forwarded-For', async () => {
            const server = edge.app.getHttpServer();
            const source = newSource();
            const get = (header?: string): request.Test => {
                const req = request(server).get('/api/v1/health').set('X-Forwarded-For', source);
                return header === undefined ? req : req.set('x-nf-client-connection-ip', header);
            };

            await get().expect(200);
            await get('not-an-ip').expect(200);
            await get('1.2.3.4, 5.6.7.8').expect(429);
        });
    });
});
