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

    it('marks every response as not cacheable and does not advertise the framework', async () => {
        const res = await request(t.app.getHttpServer()).get('/api/v1/health');

        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.headers['x-powered-by']).toBeUndefined();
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
