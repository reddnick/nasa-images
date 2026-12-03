import { type AuthKit, createAuthKit, rejectionOf } from '../../../test/support/auth-kit.js';
import { AppException } from '../../common/errors/app.exception.js';

import type { AuthContext, StartedSession } from './auth-context.js';

const PASSWORD = 'correct horse battery';
const NEW_PASSWORD = 'purple monkey dishwasher';

describe('AccountService', () => {
    let kit: AuthKit;

    beforeEach(async () => {
        kit = await createAuthKit();
    });

    async function errorOf(promise: Promise<unknown>): Promise<AppException> {
        const error = await rejectionOf(promise);
        if (!(error instanceof AppException)) throw error;
        return error;
    }

    function signUp(email = 'ann@example.com', password = PASSWORD, source = '10.0.0.1'): Promise<StartedSession> {
        return kit.accountService.signUp({ email, password }, source);
    }

    function signIn(email = 'ann@example.com', password = PASSWORD, source = '10.0.0.1'): Promise<StartedSession> {
        return kit.sessionService.signIn({ email, password }, source);
    }

    async function contextOf(started: StartedSession): Promise<AuthContext> {
        return kit.sessionService.authenticate(started.cookieValue);
    }

    describe('sign-up', () => {
        it('FR-001: creates the account and signs this device in to it', async () => {
            const started = await signUp();

            expect(started.account).toMatchObject({ email: 'ann@example.com', createdAt: kit.clock.now() });
            expect((await contextOf(started)).account.id).toBe(started.account.id);
        });

        it('FR-018: stores the password only in unreadable form', async () => {
            const { account } = await signUp();

            expect(account.passwordHash).toMatch(/^scrypt\$/);
            expect(account.passwordHash).not.toContain(PASSWORD);
        });

        it('FR-003: refuses a common password, naming the rule, and creates nothing', async () => {
            const error = await errorOf(signUp('ann@example.com', 'Password1'));

            expect(error.getStatus()).toBe(422);
            expect(error.code).toBe('auth.password-too-common');
            expect(error.details).toEqual([{ path: 'password', message: 'This password is too common.' }]);
            expect(await kit.accounts.findByEmail('ann@example.com')).toBeNull();
        });

        it('FR-003: a refused common password does not use up the sign-up limit', async () => {
            for (let i = 0; i < 6; i++) await errorOf(signUp('ann@example.com', 'iloveyou'));

            expect((await signUp()).account.email).toBe('ann@example.com');
        });

        it('FR-004, FR-019: a registered email gets the generic refusal and the account is untouched', async () => {
            const first = await signUp();

            const error = await errorOf(signUp('ann@example.com', NEW_PASSWORD, '10.0.0.2'));

            expect(error.getStatus()).toBe(409);
            expect(error.code).toBe('auth.sign-up-refused');
            expect(error.message).not.toMatch(/registered|exists|taken/i);
            expect((await kit.accounts.findByEmail('ann@example.com'))?.passwordHash).toBe(first.account.passwordHash);
            expect((await signIn()).account.id).toBe(first.account.id);
        });

        it('FR-011: refuses the 6th sign-up of an hour from one source', async () => {
            for (let i = 0; i < 5; i++) await signUp(`user${i}@example.com`);

            const error = await errorOf(signUp('user5@example.com'));

            expect(error.code).toBe('auth.too-many-attempts');
            expect(await kit.accounts.findByEmail('user5@example.com')).toBeNull();
        });
    });

    describe('change password', () => {
        it('FR-015: changes the password, keeps this device and ends every other session', async () => {
            const here = await signUp();
            const elsewhere = await signIn();

            await kit.accountService.changePassword(await contextOf(here), {
                currentPassword: PASSWORD,
                newPassword: NEW_PASSWORD,
            });

            expect((await contextOf(here)).account.id).toBe(here.account.id);
            expect((await errorOf(contextOf(elsewhere))).code).toBe('auth.session-expired');
            expect((await errorOf(signIn('ann@example.com', PASSWORD, '10.0.0.3'))).code).toBe(
                'auth.invalid-credentials',
            );
            kit.clock.advance(1000);
            expect((await signIn('ann@example.com', NEW_PASSWORD, '10.0.0.3')).account.id).toBe(here.account.id);
        });

        it('FR-015: a wrong current password changes nothing and counts as a failed check (FR-011)', async () => {
            const here = await signUp();
            const context = await contextOf(here);

            const wrong = await errorOf(
                kit.accountService.changePassword(context, { currentPassword: 'nope nope', newPassword: NEW_PASSWORD }),
            );
            const paused = await errorOf(
                kit.accountService.changePassword(context, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }),
            );

            expect(wrong.getStatus()).toBe(403);
            expect(wrong.code).toBe('auth.wrong-password');
            expect(paused.code).toBe('auth.too-many-attempts');
            kit.clock.advance(1000);
            expect((await signIn()).account.id).toBe(here.account.id);
        });

        it('FR-015 (review: password change not atomic): a failure while ending the other sessions changes nothing', async () => {
            const here = await signUp();
            const elsewhere = await signIn();
            const before = (await kit.accounts.findById(here.account.id))?.passwordHash;
            // The second write of the change fails: SQLite refuses every session delete.
            kit.db.$client.exec(
                "CREATE TRIGGER refuse_session_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'disk full'); END;",
            );

            await expect(
                kit.accountService.changePassword(await contextOf(here), {
                    currentPassword: PASSWORD,
                    newPassword: NEW_PASSWORD,
                }),
            ).rejects.toThrow('disk full');

            expect((await kit.accounts.findById(here.account.id))?.passwordHash).toBe(before);
            expect((await contextOf(elsewhere)).account.id).toBe(here.account.id);
        });

        it('FR-003: refuses a common new password before checking the current one', async () => {
            const here = await signUp();

            const error = await errorOf(
                kit.accountService.changePassword(await contextOf(here), {
                    currentPassword: 'not checked',
                    newPassword: 'superman',
                }),
            );

            expect(error.details).toEqual([{ path: 'newPassword', message: 'This password is too common.' }]);
            expect((await signIn()).account.id).toBe(here.account.id);
        });
    });

    describe('delete', () => {
        it('FR-016, FR-017: deletes the account and all its sessions once the password is confirmed', async () => {
            const here = await signUp();
            const elsewhere = await signIn();

            await kit.accountService.deleteAccount(await contextOf(here), {
                confirmation: 'password',
                password: PASSWORD,
            });

            expect(await kit.accounts.findById(here.account.id)).toBeNull();
            expect(await kit.sessions.countForAccount(here.account.id)).toBe(0);
            expect((await errorOf(contextOf(elsewhere))).code).toBe('auth.account-deleted');
        });

        it('FR-017: a wrong password deletes nothing and counts toward FR-011', async () => {
            const here = await signUp();
            const context = await contextOf(here);

            const wrong = await errorOf(
                kit.accountService.deleteAccount(context, { confirmation: 'password', password: 'nope nope' }),
            );
            const paused = await errorOf(
                kit.accountService.deleteAccount(context, { confirmation: 'password', password: PASSWORD }),
            );

            expect(wrong.code).toBe('auth.wrong-password');
            expect(paused.code).toBe('auth.too-many-attempts');
            expect(await kit.accounts.findById(here.account.id)).not.toBeNull();
        });

        it('FR-017 (changed 2026-12-03): a signed-in device deletes without the password by typing the email', async () => {
            const here = await signUp();

            await kit.accountService.deleteAccount(await contextOf(here), {
                confirmation: 'email',
                email: 'ann@example.com',
            });

            expect(await kit.accounts.findById(here.account.id)).toBeNull();
        });

        it('FR-017: an email that does not match deletes nothing and does not count toward FR-011', async () => {
            const here = await signUp();
            const context = await contextOf(here);

            const error = await errorOf(
                kit.accountService.deleteAccount(context, { confirmation: 'email', email: 'bob@example.com' }),
            );

            expect(error.getStatus()).toBe(403);
            expect(error.code).toBe('auth.email-mismatch');
            expect(await kit.accounts.findById(here.account.id)).not.toBeNull();
            await kit.accountService.deleteAccount(context, { confirmation: 'password', password: PASSWORD });
            expect(await kit.accounts.findById(here.account.id)).toBeNull();
        });

        it('FR-016: the email is free again — signing up with it creates a new, empty account', async () => {
            const here = await signUp();
            await kit.accountService.deleteAccount(await contextOf(here), {
                confirmation: 'email',
                email: 'ann@example.com',
            });

            const again = await signUp('ann@example.com', NEW_PASSWORD);

            expect(again.account.id).not.toBe(here.account.id);
        });
    });
});
