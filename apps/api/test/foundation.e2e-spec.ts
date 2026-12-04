import request from 'supertest';

import { createTestApp, type TestApp } from './support/test-app.js';

const WEB_ORIGIN = 'http://localhost:4200';

describe('API foundation (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp();
    });
    afterAll(() => t.close());

    it('answers an unknown route with 404 and a stable code in the error envelope', async () => {
        const res = await request(t.app.getHttpServer()).get('/api/v1/nothing-here');

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: { code: 'http.not-found', message: 'Not found.' } });
    });

    it('answers a malformed JSON body with 400 in the error envelope', async () => {
        const res = await request(t.app.getHttpServer())
            .post('/api/v1/health')
            .set('Content-Type', 'application/json')
            .send('{"email": ');

        expect(res.status).toBe(400);
        expect(res.body).toEqual({ error: { code: 'http.bad-request', message: 'Bad request.' } });
    });

    it('sync plan: reads a JSON body of up to 512 kB — a full push of 100 polygons is about 250 kB', async () => {
        const body = { pad: 'x'.repeat(500 * 1024) };

        const res = await request(t.app.getHttpServer()).post('/api/v1/nothing-here').send(body);

        expect(res.status).toBe(404);
    });

    it('sync plan: refuses a JSON body over 512 kB with 413 in the error envelope', async () => {
        const body = { pad: 'x'.repeat(513 * 1024) };

        const res = await request(t.app.getHttpServer()).post('/api/v1/nothing-here').send(body);

        expect(res.status).toBe(413);
        expect(res.body).toEqual({
            error: { code: 'http.payload-too-large', message: 'The request body is too large.' },
        });
    });

    it('marks every response as not cacheable and does not advertise the framework', async () => {
        const res = await request(t.app.getHttpServer()).get('/api/v1/health');

        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('security review: sends the security headers and a CSP that lets a JSON response load nothing', async () => {
        const res = await request(t.app.getHttpServer()).get('/api/v1/health');

        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['content-security-policy']).toBe(
            "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'",
        );
        // HTTPS only for a year, as the Secure __Host- session cookie already demands; no
        // includeSubDomains or preload — the API does not own the deployment's other hosts.
        expect(res.headers['strict-transport-security']).toBe('max-age=31536000');
        expect(res.headers['x-frame-options']).toBe('DENY');
        expect(res.headers['referrer-policy']).toBe('no-referrer');
    });

    it('security review: an error response carries the same headers', async () => {
        const res = await request(t.app.getHttpServer()).get('/api/v1/nothing-here');

        expect(res.status).toBe(404);
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    });

    it('allows the web origin with credentials in a CORS preflight', async () => {
        const res = await request(t.app.getHttpServer())
            .options('/api/v1/health')
            .set('Origin', WEB_ORIGIN)
            .set('Access-Control-Request-Method', 'POST')
            .set('Access-Control-Request-Headers', 'content-type');

        expect(res.status).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
        expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('does not allow a foreign origin', async () => {
        const res = await request(t.app.getHttpServer())
            .options('/api/v1/health')
            .set('Origin', 'https://evil.example')
            .set('Access-Control-Request-Method', 'POST');

        expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
});
