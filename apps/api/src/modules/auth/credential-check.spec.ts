import { Logger } from '@nestjs/common';

import { FakeClock } from '../../../test/support/fake-clock.js';
import { AppException } from '../../common/errors/app.exception.js';
import { openDatabase } from '../../database/database.js';

import { AccountRepository } from './account.repository.js';
import { CredentialCheck } from './credential-check.js';
import { AttemptLimiter } from './limits/attempt-limiter.js';
import { PasswordHasher } from './passwords/password-hasher.js';

const CHEAP = { N: 2 ** 10, r: 8, p: 1 };

describe('CredentialCheck', () => {
    let clock: FakeClock;
    let accounts: AccountRepository;
    let hasher: PasswordHasher;
    let check: CredentialCheck;

    afterEach(() => vi.restoreAllMocks());

    beforeEach(async () => {
        clock = new FakeClock();
        accounts = new AccountRepository(await openDatabase(':memory:'));
        hasher = new PasswordHasher(CHEAP);
        check = new CredentialCheck(hasher, new AttemptLimiter(clock), accounts);
        await check.onModuleInit();
        await accounts.create({
            id: '0b8f2c1e-0000-4000-8000-000000000001',
            email: 'ann@example.com',
            passwordHash: await hasher.hash('correct horse battery'),
            createdAt: clock.now(),
        });
    });

    async function rejection(promise: Promise<unknown>): Promise<AppException> {
        const error: unknown = await promise.then(
            () => undefined,
            (reason: unknown) => reason,
        );
        if (!(error instanceof AppException)) throw new Error('expected an AppException');
        return error;
    }

    it('FR-007: returns the account when the password matches', async () => {
        expect((await check.verify('ann@example.com', 'correct horse battery'))?.email).toBe('ann@example.com');
    });

    it('FR-012: returns nothing for a wrong password and for an unknown email alike', async () => {
        expect(await check.verify('ann@example.com', 'wrong password')).toBeNull();
        expect(await check.verify('nobody@example.com', 'correct horse battery')).toBeNull();
    });

    it('FR-012, SC-004: an unknown email still costs one full password check', async () => {
        const verify = vi.spyOn(hasher, 'verify');

        await check.verify('nobody@example.com', 'whatever');

        expect(verify).toHaveBeenCalledTimes(1);
        expect(verify.mock.calls[0]?.[1]).toMatch(/^scrypt\$1024\$8\$1\$/);
    });

    it('FR-011: a failed check makes the next one for that email wait, with the time to wait', async () => {
        await check.verify('ann@example.com', 'wrong password');

        const error = await rejection(check.verify('ann@example.com', 'correct horse battery'));

        expect(error.getStatus()).toBe(429);
        expect(error.code).toBe('auth.too-many-attempts');
        expect(error.details).toEqual({ retryAfterSeconds: 1 });
        expect(error.headers).toEqual({ 'Retry-After': '1' });
    });

    it('FR-011: after the wait the right password gets through and resets the pause', async () => {
        await check.verify('ann@example.com', 'wrong password');
        clock.advance(1000);

        expect(await check.verify('ann@example.com', 'correct horse battery')).not.toBeNull();
        expect(await check.verify('ann@example.com', 'correct horse battery')).not.toBeNull();
    });

    it('an unexpected failure counts nothing and leaves the email free', async () => {
        vi.spyOn(accounts, 'findByEmail').mockRejectedValueOnce(new Error('disk I/O error'));

        await expect(check.verify('ann@example.com', 'correct horse battery')).rejects.toThrow('disk I/O error');
        expect(await check.verify('ann@example.com', 'correct horse battery')).not.toBeNull();
    });

    it('review: a failed rehash never turns a correct password into an error, and logs no secret', async () => {
        const stronger = new PasswordHasher({ N: 2 ** 11, r: 8, p: 1 });
        const upgraded = new CredentialCheck(stronger, new AttemptLimiter(clock), accounts);
        await upgraded.onModuleInit();
        vi.spyOn(accounts, 'updatePasswordHash').mockRejectedValueOnce(new Error('database is locked'));
        const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

        const account = await upgraded.verify('ann@example.com', 'correct horse battery');

        expect(account?.email).toBe('ann@example.com');
        expect(warned).toHaveBeenCalledTimes(1);
        const logged = warned.mock.calls.flat().join(' ');
        expect(logged).not.toContain('correct horse battery');
        expect(logged).not.toContain('ann@example.com');
        expect(await upgraded.verify('ann@example.com', 'correct horse battery')).not.toBeNull();
    });

    it('ADR-0008: rehashes a password stored with an older cost after a successful check', async () => {
        const stronger = new PasswordHasher({ N: 2 ** 11, r: 8, p: 1 });
        const upgraded = new CredentialCheck(stronger, new AttemptLimiter(clock), accounts);
        await upgraded.onModuleInit();

        await upgraded.verify('ann@example.com', 'correct horse battery');

        expect((await accounts.findByEmail('ann@example.com'))?.passwordHash).toMatch(/^scrypt\$2048\$/);
    });
});
