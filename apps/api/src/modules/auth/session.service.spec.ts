import { randomUUID } from 'node:crypto';

import { type AuthKit, createAuthKit, rejectionOf } from '../../../test/support/auth-kit.js';
import { AppException } from '../../common/errors/app.exception.js';

import type { StartedSession } from './auth-context.js';
import { parseSessionCookie } from './session-cookie.js';

const DAY = 24 * 60 * 60 * 1000;
const PASSWORD = 'correct horse battery';

describe('SessionService', () => {
    let kit: AuthKit;
    let accountId: string;

    beforeEach(async () => {
        kit = await createAuthKit();
        accountId = randomUUID();
        await kit.accounts.create({
            id: accountId,
            email: 'ann@example.com',
            passwordHash: await kit.hasher.hash(PASSWORD),
            createdAt: kit.clock.now(),
        });
    });

    async function codeOf(promise: Promise<unknown>): Promise<string> {
        const error = await rejectionOf(promise);
        if (!(error instanceof AppException)) throw error;
        return error.code;
    }

    function signIn(source = '10.0.0.1', email = 'ann@example.com', password = PASSWORD): Promise<StartedSession> {
        return kit.sessionService.signIn({ email, password }, source);
    }

    describe('sign-in', () => {
        it('FR-007: signs in with email and password and starts a session for this account', async () => {
            kit.clock.advance(DAY);

            const started = await signIn();

            expect(started.account).toMatchObject({ id: accountId, email: 'ann@example.com' });
            expect(started.account.lastSignInAt).toEqual(kit.clock.now());
            const parsed = parseSessionCookie(started.cookieValue);
            expect(parsed?.accountId).toBe(accountId);
            expect(await kit.sessions.findByTokenHash(parsed?.tokenHash ?? '')).not.toBeNull();
        });

        it('FR-012: refuses a wrong password and an unknown email with the same code', async () => {
            expect(await codeOf(signIn('10.0.0.1', 'ann@example.com', 'wrong password'))).toBe(
                'auth.invalid-credentials',
            );
            expect(await codeOf(signIn('10.0.0.1', 'nobody@example.com'))).toBe('auth.invalid-credentials');
        });

        it('FR-011: refuses the 21st failed sign-in of a minute from one source, whatever the email', async () => {
            for (let i = 0; i < 20; i++) {
                expect(await codeOf(signIn('10.0.0.9', `user${i}@example.com`))).toBe('auth.invalid-credentials');
            }

            expect(await codeOf(signIn('10.0.0.9'))).toBe('auth.too-many-attempts');
            expect((await signIn('10.0.0.10')).account.id).toBe(accountId);
        });

        it('FR-011: a source within its limit is not slowed by successful sign-ins', async () => {
            for (let i = 0; i < 25; i++) await signIn('10.0.0.1');

            expect(await kit.sessions.countForAccount(accountId)).toBe(25);
        });

        it('ends the session the device already had when it signs in again', async () => {
            const first = await signIn();

            await kit.sessionService.signIn(
                { email: 'ann@example.com', password: PASSWORD },
                '10.0.0.1',
                first.cookieValue,
            );

            expect(await kit.sessions.countForAccount(accountId)).toBe(1);
            expect(await codeOf(kit.sessionService.authenticate(first.cookieValue))).toBe('auth.session-expired');
        });
    });

    describe('authenticate', () => {
        it('FR-008: accepts a live session and returns its account', async () => {
            const { cookieValue } = await signIn();

            const context = await kit.sessionService.authenticate(cookieValue);

            expect(context.account.id).toBe(accountId);
        });

        it('FR-010: refuses a request without a session, or with a malformed one, as not signed in', async () => {
            expect(await codeOf(kit.sessionService.authenticate(undefined))).toBe('auth.not-signed-in');
            expect(await codeOf(kit.sessionService.authenticate('garbage'))).toBe('auth.not-signed-in');
        });

        it('FR-008: a session unused for 14 days expires', async () => {
            const { cookieValue } = await signIn();
            kit.clock.advance(14 * DAY - 1);
            await kit.sessionService.authenticate(cookieValue);

            kit.clock.advance(14 * DAY);

            expect(await codeOf(kit.sessionService.authenticate(cookieValue))).toBe('auth.session-expired');
        });

        it('FR-008: a session used every 13 days still expires 90 days after sign-in', async () => {
            const { cookieValue } = await signIn();
            for (let day = 13; day < 90; day += 13) {
                kit.clock.advance(13 * DAY);
                await kit.sessionService.authenticate(cookieValue);
            }
            kit.clock.advance(90 * DAY - 13 * 6 * DAY);

            expect(await codeOf(kit.sessionService.authenticate(cookieValue))).toBe('auth.session-expired');
        });

        it('FR-008: an expired session row is deleted when it is met', async () => {
            const { cookieValue } = await signIn();
            kit.clock.advance(15 * DAY);

            await rejectionOf(kit.sessionService.authenticate(cookieValue));

            expect(await kit.sessions.countForAccount(accountId)).toBe(0);
        });

        it('sync FR-024: a session of a deleted account is refused as "account no longer exists"', async () => {
            const { cookieValue } = await signIn();
            await kit.accounts.delete(accountId);

            expect(await codeOf(kit.sessionService.authenticate(cookieValue))).toBe('auth.account-deleted');
        });
    });

    describe('sign-out', () => {
        it('FR-010: ends this session at once; its later use is refused', async () => {
            const { cookieValue } = await signIn();

            await kit.sessionService.signOut(cookieValue);

            expect(await codeOf(kit.sessionService.authenticate(cookieValue))).toBe('auth.session-expired');
        });

        it('FR-010: signing out without a session is a no-op', async () => {
            await expect(kit.sessionService.signOut(undefined)).resolves.toBeUndefined();
        });

        it('FR-013: "sign out of all other devices" ends every other session and keeps this one', async () => {
            const here = await signIn();
            const laptop = await signIn();
            const phone = await signIn();

            await kit.sessionService.signOutOthers(await kit.sessionService.authenticate(here.cookieValue));

            expect((await kit.sessionService.authenticate(here.cookieValue)).account.id).toBe(accountId);
            expect(await codeOf(kit.sessionService.authenticate(laptop.cookieValue))).toBe('auth.session-expired');
            expect(await codeOf(kit.sessionService.authenticate(phone.cookieValue))).toBe('auth.session-expired');
        });
    });

    it('FR-008: the sweep deletes expired sessions only', async () => {
        await signIn();
        kit.clock.advance(10 * DAY);
        await signIn();
        kit.clock.advance(5 * DAY);

        expect(await kit.sessionService.sweepExpired()).toBe(1);
        expect(await kit.sessions.countForAccount(accountId)).toBe(1);
    });
});
