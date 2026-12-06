import { openDatabase } from '../../database/database.js';

import { AccountRepository } from './account.repository.js';
import { SessionRepository } from './session.repository.js';

const T0 = new Date('2026-12-03T10:00:00.000Z');

describe('AccountRepository on SQLite', () => {
    let accounts: AccountRepository;
    let sessions: SessionRepository;

    beforeEach(async () => {
        const db = await openDatabase(':memory:');
        accounts = new AccountRepository(db);
        sessions = new SessionRepository(db);
    });

    function newAccount(id: string, email: string): Parameters<AccountRepository['create']>[0] {
        return { id, email, passwordHash: 'scrypt$1$1$1$a$b', createdAt: T0 };
    }

    it('FR-021: stores an account with its sign-in time equal to its creation time', async () => {
        const created = await accounts.create(newAccount('a1', 'ann@example.com'));

        expect(created).toMatchObject({ id: 'a1', email: 'ann@example.com', createdAt: T0, lastSignInAt: T0 });
        expect(await accounts.findByEmail('ann@example.com')).toEqual(created);
    });

    it('FR-002: refuses a second account with the same email without changing the first', async () => {
        await accounts.create(newAccount('a1', 'ann@example.com'));

        expect(await accounts.create({ ...newAccount('a2', 'ann@example.com'), passwordHash: 'other' })).toBeNull();
        expect((await accounts.findByEmail('ann@example.com'))?.id).toBe('a1');
        expect((await accounts.findByEmail('ann@example.com'))?.passwordHash).toBe('scrypt$1$1$1$a$b');
    });

    it('FR-016: deleting an account deletes its sessions in the same statement', async () => {
        await accounts.create(newAccount('a1', 'ann@example.com'));
        await accounts.create(newAccount('b1', 'bob@example.com'));
        for (const [hash, accountId] of [
            ['h1', 'a1'],
            ['h2', 'a1'],
            ['h3', 'b1'],
        ] as const) {
            await sessions.create({ tokenHash: hash, accountId, createdAt: T0, lastUsedAt: T0, expiresAt: T0 });
        }

        expect(await accounts.delete('a1')).toBe(true);

        expect(await accounts.findById('a1')).toBeNull();
        expect(await sessions.countForAccount('a1')).toBe(0);
        expect(await sessions.countForAccount('b1')).toBe(1);
    });
});
