import request from 'supertest';

import { type AppDatabase, DATABASE } from '../src/database/database.js';
import { accounts } from '../src/modules/auth/index.js';

import { clientOf, COOKIE_NAME, newEmail, PASSWORD, sessionCookie, sessionSetCookie } from './support/http.js';
import { createTestApp, type TestApp } from './support/test-app.js';

const NEW_PASSWORD = 'purple monkey dishwasher';

describe('Accounts (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp();
    });
    afterAll(() => t.close());

    function server(): ReturnType<TestApp['app']['getHttpServer']> {
        return t.app.getHttpServer();
    }

    async function registered(): Promise<{ email: string; cookie: string; id: string }> {
        const email = newEmail();
        const res = await clientOf(t.app).signUp(email).expect(201);
        return { email, cookie: sessionCookie(res), id: String(res.body.data.id) };
    }

    function changePassword(cookie: string, body: object): request.Test {
        return request(server()).put('/api/v1/accounts/me/password').set('Cookie', cookie).send(body);
    }

    function deleteAccount(cookie: string, body: object): request.Test {
        return request(server()).delete('/api/v1/accounts/me').set('Cookie', cookie).send(body);
    }

    describe('POST /api/v1/accounts — sign up', () => {
        it('FR-001: creates the account and signs this device in', async () => {
            const email = newEmail();

            const res = await clientOf(t.app).signUp(email);

            expect(res.status).toBe(201);
            expect(res.body).toEqual({
                data: {
                    id: expect.stringMatching(/^[0-9a-f-]{36}$/),
                    email,
                    createdAt: t.clock.now().toISOString(),
                    lastSignInAt: t.clock.now().toISOString(),
                },
            });
            const me = await clientOf(t.app).me(sessionCookie(res));
            expect(me.status).toBe(200);
            expect(me.body.data.email).toBe(email);
        });

        it('FR-002: trims and lower-cases the email, and treats it as the same email afterwards', async () => {
            const local = newEmail().split('@')[0] ?? '';

            const res = await clientOf(t.app).signUp(`  ${local.toUpperCase()}@Example.COM `);
            const again = await clientOf(t.app).signUp(`${local}@example.com`);

            expect(res.body.data.email).toBe(`${local}@example.com`);
            expect(again.status).toBe(409);
        });

        it('FR-003: refuses a 7-character password, naming the rule', async () => {
            const res = await clientOf(t.app).signUp(newEmail(), '1234567');

            expect(res.status).toBe(422);
            expect(res.body.error).toEqual({
                code: 'validation.failed',
                message: 'The request is not valid.',
                details: [{ path: 'password', message: 'Use at least 8 characters.' }],
            });
        });

        it('FR-003: refuses one of the most common passwords, naming the rule', async () => {
            const res = await clientOf(t.app).signUp(newEmail(), 'Baseball');

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('auth.password-too-common');
            expect(res.body.error.details).toEqual([{ path: 'password', message: 'This password is too common.' }]);
        });

        it('FR-004, FR-019: a registered email gets the generic refusal, never "registered"', async () => {
            const { email } = await registered();

            const res = await clientOf(t.app).signUp(email, NEW_PASSWORD);

            expect(res.status).toBe(409);
            expect(res.body).toEqual({
                error: {
                    code: 'auth.sign-up-refused',
                    message: 'This account could not be created. Sign in, or use a different email.',
                },
            });
            expect(sessionSetCookie(res)).toBeUndefined();
            await clientOf(t.app).signIn(email).expect(201);
        });

        it('FR-011, FR-024 (changed 2026-12-04): one source gets at most 5 sign-up attempts an hour, successful ones included', async () => {
            const device = clientOf(t.app);
            for (let i = 0; i < 5; i++) await device.signUp(newEmail()).expect(201);

            const res = await device.signUp(newEmail());

            expect(res.status).toBe(429);
            expect(Number(res.headers['retry-after'])).toBeGreaterThan(3500);
        });

        it('refuses unknown fields', async () => {
            const res = await request(server())
                .post('/api/v1/accounts')
                .send({ email: newEmail(), password: PASSWORD, isAdmin: true });

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('validation.failed');
        });

        it('FR-018, SC-003: the password is in no response and in no stored column', async () => {
            const secret = 'a very particular secret';
            const email = newEmail();
            const res = await clientOf(t.app).signUp(email, secret);

            const db = t.app.get<symbol, AppDatabase>(DATABASE);
            const rows = db.select().from(accounts).all();

            expect(JSON.stringify(res.body)).not.toContain(secret);
            expect(JSON.stringify(rows)).not.toContain(secret);
            expect(rows.find(row => row.email === email)?.passwordHash).toMatch(/^scrypt\$/);
        });
    });

    describe('PUT /api/v1/accounts/me/password — change the password', () => {
        it('FR-015, SC-005: changes it, keeps this device, ends the others', async () => {
            const { email, cookie } = await registered();
            const other = sessionCookie(await clientOf(t.app).signIn(email));

            await changePassword(cookie, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }).expect(204);

            await clientOf(t.app).me(cookie).expect(200);
            expect((await clientOf(t.app).me(other)).body.error.code).toBe('auth.session-expired');
            expect((await clientOf(t.app).signIn(email)).status).toBe(401);
            t.clock.advance(1000);
            await clientOf(t.app).signIn(email, NEW_PASSWORD).expect(201);
        });

        it('FR-015, FR-011: a wrong current password is 403 and counts toward the pause', async () => {
            const { cookie } = await registered();

            const wrong = await changePassword(cookie, { currentPassword: 'nope nope', newPassword: NEW_PASSWORD });
            const paused = await changePassword(cookie, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

            expect(wrong.status).toBe(403);
            expect(wrong.body.error.code).toBe('auth.wrong-password');
            expect(paused.status).toBe(429);
        });

        it('FR-003: the new password follows the rules', async () => {
            const { cookie } = await registered();

            const short = await changePassword(cookie, { currentPassword: PASSWORD, newPassword: 'short' });
            const common = await changePassword(cookie, { currentPassword: PASSWORD, newPassword: 'trustno1' });

            expect(short.body.error.details).toEqual([{ path: 'newPassword', message: 'Use at least 8 characters.' }]);
            expect(common.status).toBe(422);
        });

        it('needs a session', async () => {
            const res = await request(server())
                .put('/api/v1/accounts/me/password')
                .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

            expect(res.status).toBe(401);
        });
    });

    describe('DELETE /api/v1/accounts/me — delete the account', () => {
        it('FR-016, FR-017, SC-007: with the password, erases the account and every session at once', async () => {
            const { email, cookie } = await registered();
            const other = sessionCookie(await clientOf(t.app).signIn(email));

            const res = await deleteAccount(cookie, { confirmation: 'password', password: PASSWORD });

            expect(res.status).toBe(204);
            expect(sessionSetCookie(res)).toMatch(new RegExp(`^${COOKIE_NAME}=;`));
            expect((await clientOf(t.app).me(cookie)).body.error.code).toBe('auth.account-deleted');
            expect((await clientOf(t.app).me(other)).body.error.code).toBe('auth.account-deleted');
            expect((await clientOf(t.app).signIn(email)).body.error.code).toBe('auth.invalid-credentials');
        });

        it('FR-016: the email is free again for a new, empty account', async () => {
            const { email, cookie, id } = await registered();
            await deleteAccount(cookie, { confirmation: 'password', password: PASSWORD }).expect(204);

            const again = await clientOf(t.app).signUp(email, NEW_PASSWORD);

            expect(again.status).toBe(201);
            expect(again.body.data.id).not.toBe(id);
        });

        it('FR-017: a wrong password deletes nothing, then the email is paused', async () => {
            const { cookie } = await registered();

            const wrong = await deleteAccount(cookie, { confirmation: 'password', password: 'nope nope' });
            const paused = await deleteAccount(cookie, { confirmation: 'password', password: PASSWORD });

            expect(wrong.status).toBe(403);
            expect(wrong.body.error.code).toBe('auth.wrong-password');
            expect(paused.status).toBe(429);
            await clientOf(t.app).me(cookie).expect(200);
        });

        it('FR-017 (changed 2026-12-03): forgot the password — the typed email deletes from a signed-in device', async () => {
            const { email, cookie } = await registered();

            const res = await deleteAccount(cookie, { confirmation: 'email', email: ` ${email.toUpperCase()} ` });

            expect(res.status).toBe(204);
            expect((await clientOf(t.app).me(cookie)).body.error.code).toBe('auth.account-deleted');
        });

        it('FR-017: an email that is not the account’s deletes nothing and is not paused', async () => {
            const { cookie } = await registered();

            const mismatch = await deleteAccount(cookie, { confirmation: 'email', email: newEmail() });

            expect(mismatch.status).toBe(403);
            expect(mismatch.body.error.code).toBe('auth.email-mismatch');
            await clientOf(t.app).me(cookie).expect(200);
            await deleteAccount(cookie, { confirmation: 'password', password: PASSWORD }).expect(204);
        });

        it('FR-017: a body without a confirmation is 422', async () => {
            const { cookie } = await registered();

            const res = await deleteAccount(cookie, {});

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('validation.failed');
        });

        it('needs a session', async () => {
            const res = await request(server())
                .delete('/api/v1/accounts/me')
                .send({ confirmation: 'password', password: PASSWORD });

            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('auth.not-signed-in');
        });
    });
});
