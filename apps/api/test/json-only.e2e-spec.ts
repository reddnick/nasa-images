import request from 'supertest';

import { clientOf, newEmail, PASSWORD, sessionCookie, sessionSetCookie } from './support/http.js';
import { createTestApp, newSource, type TestApp } from './support/test-app.js';

const UNSUPPORTED = {
    error: { code: 'http.unsupported-media-type', message: 'Only application/json request bodies are accepted.' },
};

/** Every route that takes a body, with a body it would accept as JSON. */
const BODY_ROUTES = [
    ['POST', '/api/v1/accounts'],
    ['POST', '/api/v1/sessions'],
    ['PUT', '/api/v1/accounts/me/password'],
    ['DELETE', '/api/v1/accounts/me'],
] as const;

describe('JSON-only request bodies (e2e, QA 2026-12-04 login CSRF)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp();
    });
    afterAll(() => t.close());

    function server(): ReturnType<TestApp['app']['getHttpServer']> {
        return t.app.getHttpServer();
    }

    it('QA login CSRF: a form-encoded sign-in with correct credentials gets 415, no cookie and no session', async () => {
        const email = newEmail();
        await clientOf(t.app).signUp(email).expect(201);
        const source = newSource();

        const res = await request(server())
            .post('/api/v1/sessions')
            .set('X-Forwarded-For', source)
            .type('form')
            .send({ email, password: PASSWORD });

        expect(res.status).toBe(415);
        expect(res.body).toEqual(UNSUPPORTED);
        expect(sessionSetCookie(res)).toBeUndefined();
        expect(res.headers['cache-control']).toBe('no-store');
    });

    it('QA login CSRF: a form-encoded sign-up creates no account', async () => {
        const email = newEmail();

        const res = await request(server())
            .post('/api/v1/accounts')
            .set('X-Forwarded-For', newSource())
            .type('form')
            .send({ email, password: 'a long unusual secret' });

        expect(res.status).toBe(415);
        expect(sessionSetCookie(res)).toBeUndefined();
        await clientOf(t.app).signIn(email, 'a long unusual secret').expect(401);
    });

    it.each(['text/plain', 'multipart/form-data; boundary=x', 'application/x-www-form-urlencoded'])(
        'every route with a body refuses %s with 415 before anything else',
        async contentType => {
            for (const [method, path] of BODY_ROUTES) {
                const res = await request(server())
                    [method === 'POST' ? 'post' : method === 'PUT' ? 'put' : 'delete'](path)
                    .set('X-Forwarded-For', newSource())
                    .set('Content-Type', contentType)
                    .send('email=a%40b.c&password=x');

                expect(res.status, `${method} ${path}`).toBe(415);
                expect(res.body, `${method} ${path}`).toEqual(UNSUPPORTED);
            }
        },
    );

    it('JSON with a charset is accepted, and a request without a body is not refused', async () => {
        const email = newEmail();
        await request(server())
            .post('/api/v1/accounts')
            .set('X-Forwarded-For', newSource())
            .set('Content-Type', 'application/json; charset=utf-8')
            .send(JSON.stringify({ email, password: PASSWORD }))
            .expect(201);
        await request(server()).delete('/api/v1/sessions/current').expect(204);
    });

    it('live e2e 2026-12-04: an empty body with Content-Length 0 and no type (a proxied DELETE) is not refused', async () => {
        const res = await request(server()).delete('/api/v1/sessions/current').set('Content-Length', '0').send();

        expect(res.status).toBe(204);
    });

    it.each(['null', '123', '"text"', 'true', '[]'])(
        'QA re-test 2026-12-04: valid JSON that is not an object (%s) gets 422 validation.failed on every body route',
        async body => {
            const signUp = await clientOf(t.app).signUp(newEmail()).expect(201);
            const cookie = sessionCookie(signUp);
            for (const [method, path] of BODY_ROUTES) {
                const res = await request(server())
                    [method === 'POST' ? 'post' : method === 'PUT' ? 'put' : 'delete'](path)
                    .set('X-Forwarded-For', newSource())
                    .set('Cookie', cookie)
                    .set('Content-Type', 'application/json')
                    .send(body);

                expect(res.status, `${method} ${path} ${body}`).toBe(422);
                expect(res.body.error.code, `${method} ${path} ${body}`).toBe('validation.failed');
            }
        },
    );

    it('QA re-test 2026-12-04: only unparseable JSON keeps the 400 http.bad-request', async () => {
        const res = await request(server())
            .post('/api/v1/sessions')
            .set('X-Forwarded-For', newSource())
            .set('Content-Type', 'application/json')
            .send('{"email":');

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('http.bad-request');
    });

    it('the JSON body limit is 512 kB, the size of a full sync push (sync plan § Configuration)', async () => {
        const res = await request(server())
            .post('/api/v1/sessions')
            .set('X-Forwarded-For', newSource())
            .send({ email: 'a@b.c', password: 'x'.repeat(520 * 1024) });

        expect(res.status).toBe(413);
    });

    it('no urlencoded parser is installed at all', () => {
        const instance = t.app.getHttpAdapter().getInstance() as { router: { stack: { name: string }[] } };
        const names = instance.router.stack.map(layer => layer.name);

        expect(names).toContain('jsonParser');
        expect(names).not.toContain('urlencodedParser');
    });
});
