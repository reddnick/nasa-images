import request from 'supertest';

import { clientOf, COOKIE_NAME, newEmail, PASSWORD, sessionCookie, sessionSetCookie } from './support/http.js';
import { createTestApp, type TestApp } from './support/test-app.js';

const DAY = 24 * 60 * 60 * 1000;

describe('Sessions (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp();
    });
    afterAll(() => t.close());

    function server(): ReturnType<TestApp['app']['getHttpServer']> {
        return t.app.getHttpServer();
    }

    async function registered(): Promise<{ email: string; cookie: string }> {
        const email = newEmail();
        const res = await clientOf(t.app).signUp(email).expect(201);
        return { email, cookie: sessionCookie(res) };
    }

    describe('POST /api/v1/sessions — sign in', () => {
        it('FR-007: signs in and answers the account in the data envelope', async () => {
            const { email } = await registered();

            const res = await clientOf(t.app).signIn(email);

            expect(res.status).toBe(201);
            expect(res.body).toEqual({
                data: {
                    id: expect.any(String),
                    email,
                    createdAt: expect.any(String),
                    lastSignInAt: t.clock.now().toISOString(),
                },
            });
            expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
        });

        it('FR-020: sets the session in an HttpOnly, Secure, SameSite=Strict, host-only cookie', async () => {
            const { email } = await registered();

            const line = sessionSetCookie(await clientOf(t.app).signIn(email)) ?? '';

            expect(line).toMatch(new RegExp(`^${COOKIE_NAME}=[0-9a-f-]{36}\\.[\\w-]{43};`));
            expect(line).toContain('HttpOnly');
            expect(line).toContain('Secure');
            expect(line).toContain('SameSite=Strict');
            expect(line).toContain('Path=/');
            expect(line).toContain('Max-Age=7776000');
            expect(line).not.toMatch(/Domain=/i);
        });

        it('FR-012, SC-004: a wrong password and an unknown email get the same answer', async () => {
            const { email } = await registered();

            const wrong = await clientOf(t.app).signIn(email, 'wrong password');
            const unknown = await clientOf(t.app).signIn(newEmail());

            expect(wrong.status).toBe(401);
            expect(unknown.status).toBe(401);
            expect(wrong.body).toEqual(unknown.body);
            expect(wrong.body.error.code).toBe('auth.invalid-credentials');
            expect(sessionSetCookie(wrong)).toBeUndefined();
        });

        it('FR-011: the next check for an email waits, and the answer says how long', async () => {
            const { email } = await registered();
            await clientOf(t.app).signIn(email, 'wrong password').expect(401);

            const res = await clientOf(t.app).signIn(email);

            expect(res.status).toBe(429);
            expect(res.headers['retry-after']).toBe('1');
            expect(res.body.error).toEqual({
                code: 'auth.too-many-attempts',
                message: 'Too many attempts. Try again in 1 s.',
                details: { retryAfterSeconds: 1 },
            });
            t.clock.advance(1000);
            await clientOf(t.app).signIn(email).expect(201);
        });

        it('FR-011: one source gets at most 20 failed sign-ins a minute', async () => {
            const attacker = clientOf(t.app);
            for (let i = 0; i < 20; i++) await attacker.signIn(newEmail()).expect(401);

            const res = await attacker.signIn(newEmail());

            expect(res.status).toBe(429);
            expect(res.body.error.code).toBe('auth.too-many-attempts');
        });

        it('FR-019: the per-email pause looks the same for an unknown email', async () => {
            const email = newEmail();
            await clientOf(t.app).signIn(email).expect(401);

            expect((await clientOf(t.app).signIn(email)).status).toBe(429);
        });

        it('answers a body that fails the schema with 422 and per-field details', async () => {
            const res = await request(server()).post('/api/v1/sessions').send({ email: 'not-an-email' });

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('validation.failed');
            expect(res.body.error.details).toEqual(
                expect.arrayContaining([
                    { path: 'email', message: 'Enter an email address like name@example.com.' },
                    expect.objectContaining({ path: 'password' }),
                ]),
            );
        });
    });

    describe('GET /api/v1/accounts/me — the session check', () => {
        it('FR-010: refuses a request without a session as not signed in', async () => {
            const res = await clientOf(t.app).me();

            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('auth.not-signed-in');
        });

        it('FR-020 (changed 2026-12-04): a request without a session cookie gets 401 and no clearing Set-Cookie, so another site cannot sign the device out', async () => {
            for (const path of ['/api/v1/accounts/me', '/api/v1/sessions/others']) {
                const res = await request(server())
                    [path.endsWith('/me') ? 'get' : 'delete'](path)
                    .set('X-Forwarded-For', clientOf(t.app).source);

                expect(res.status, path).toBe(401);
                expect(res.headers['set-cookie'], path).toBeUndefined();
            }
        });

        it('FR-020 (changed 2026-12-04): a session cookie the server refuses is cleared in the same 401', async () => {
            const { cookie } = await registered();
            await request(server()).delete('/api/v1/sessions/current').set('Cookie', cookie).expect(204);

            const res = await clientOf(t.app).me(cookie);

            expect(res.status).toBe(401);
            expect(sessionSetCookie(res)).toMatch(new RegExp(`^${COOKIE_NAME}=;.*Expires=Thu, 01 Jan 1970`));
        });

        it('FR-008: a session survives while used, and expires after 14 days unused', async () => {
            const { cookie } = await registered();
            t.clock.advance(13 * DAY);
            await clientOf(t.app).me(cookie).expect(200);

            t.clock.advance(14 * DAY);
            const res = await clientOf(t.app).me(cookie);

            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('auth.session-expired');
            expect(sessionSetCookie(res)).toMatch(new RegExp(`^${COOKIE_NAME}=;.*Expires=Thu, 01 Jan 1970`));
        });
    });

    describe('DELETE /api/v1/sessions/current — sign out', () => {
        it('FR-010, SC-005: ends this session at once and clears the cookie', async () => {
            const { cookie } = await registered();

            const res = await request(server()).delete('/api/v1/sessions/current').set('Cookie', cookie);

            expect(res.status).toBe(204);
            expect(res.text).toBe('');
            expect(sessionSetCookie(res)).toMatch(new RegExp(`^${COOKIE_NAME}=;`));
            expect((await clientOf(t.app).me(cookie)).body.error.code).toBe('auth.session-expired');
        });

        it('FR-010: signing out without a session still succeeds', async () => {
            await request(server()).delete('/api/v1/sessions/current').expect(204);
        });
    });

    describe('DELETE /api/v1/sessions/others — sign out of all other devices', () => {
        it('FR-013, SC-005: ends every other session of the account and keeps this one', async () => {
            const { email, cookie: here } = await registered();
            const laptop = sessionCookie(await clientOf(t.app).signIn(email));
            const phone = sessionCookie(await clientOf(t.app).signIn(email));

            await request(server()).delete('/api/v1/sessions/others').set('Cookie', here).expect(204);

            await clientOf(t.app).me(here).expect(200);
            expect((await clientOf(t.app).me(laptop)).body.error.code).toBe('auth.session-expired');
            expect((await clientOf(t.app).me(phone)).body.error.code).toBe('auth.session-expired');
        });

        it('FR-013: needs a session', async () => {
            const res = await request(server()).delete('/api/v1/sessions/others');

            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('auth.not-signed-in');
        });
    });
});
