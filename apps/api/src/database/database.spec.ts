import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';

import { accounts } from '../modules/auth/auth.tables.js';

import { type AppDatabase, inTransaction, openDatabase } from './database.js';

/** The permission bits of a file, e.g. `0o600`. */
function modeOf(path: string): number {
    return statSync(path).mode & 0o777;
}

describe('openDatabase', () => {
    let dir: string;
    let db: AppDatabase | undefined;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'api-db-'));
    });
    afterEach(() => {
        db?.$client.close();
        db = undefined;
        rmSync(dir, { recursive: true, force: true });
    });

    it('security review: creates a file-backed database readable and writable by the owner only (0600)', async () => {
        const file = join(dir, 'nested', 'api.sqlite');

        db = await openDatabase(`file:${file}`);

        expect(modeOf(file).toString(8)).toBe('600');
        // The WAL and shared-memory files hold the same rows; SQLite gives them the database file's mode.
        for (const sidecar of [`${file}-wal`, `${file}-shm`]) expect(modeOf(sidecar).toString(8)).toBe('600');
    });

    it('security review: tightens a database file that already exists with wider permissions', async () => {
        const file = join(dir, 'api.sqlite');
        writeFileSync(file, '');
        chmodSync(file, 0o644);

        db = await openDatabase(`file:${file}`);

        expect(modeOf(file).toString(8)).toBe('600');
    });

    it('opens an in-memory database with the schema and foreign keys on', async () => {
        const opened = await openDatabase(':memory:');
        db = opened;

        expect((await opened.$client.execute('PRAGMA foreign_keys')).rows[0]?.[0]).toBe(1);
        const tables = await opened.$client.execute("SELECT name FROM sqlite_master WHERE name = 'accounts'");
        expect(tables.rows).toHaveLength(1);
    });

    it('ADR-0014: opens a file in WAL mode and migrates it once — a second start applies nothing again', async () => {
        const url = `file:${join(dir, 'api.sqlite')}`;
        (await openDatabase(url)).$client.close();

        const reopened = await openDatabase(url);
        db = reopened;

        expect((await reopened.$client.execute('PRAGMA journal_mode')).rows[0]?.[0]).toBe('wal');
        const applied = await reopened.$client.execute('SELECT count(*) FROM __drizzle_migrations');
        const files = await reopened.$client.execute("SELECT count(*) FROM sqlite_master WHERE name = 'sync_receipts'");
        expect(applied.rows[0]?.[0]).toBeGreaterThan(0);
        expect(files.rows[0]?.[0]).toBe(1);
    });
});

describe('inTransaction (ADR-0014)', () => {
    let db: AppDatabase;

    beforeEach(async () => {
        db = await openDatabase(':memory:');
    });
    afterEach(() => db.$client.close());

    const account = (id: string): typeof accounts.$inferInsert => ({
        id,
        email: `${id}@example.com`,
        passwordHash: 'scrypt$x',
        createdAt: new Date(0),
        lastSignInAt: new Date(0),
    });

    it('commits everything the work wrote', async () => {
        await inTransaction(db, async tx => {
            await tx.insert(accounts).values(account('a')).run();
            await tx.insert(accounts).values(account('b')).run();
        });

        expect(await db.select().from(accounts).all()).toHaveLength(2);
    });

    it('rolls back everything when the work rejects, and passes the error on', async () => {
        const failing = inTransaction(db, async tx => {
            await tx.insert(accounts).values(account('a')).run();
            throw new Error('boom');
        });

        await expect(failing).rejects.toThrow('boom');
        expect(await db.select().from(accounts).all()).toEqual([]);
    });

    it('runs transactions started together one after another, in the order they were asked for', async () => {
        const steps: string[] = [];
        const work = (name: string) => async (tx: Parameters<Parameters<typeof inTransaction>[1]>[0]) => {
            steps.push(`${name} begins`);
            await tx.run(sql`select 1`);
            await tx.insert(accounts).values(account(name)).run();
            steps.push(`${name} ends`);
            return name;
        };

        // On `:memory:` (one connection) two overlapping transactions would fail outright.
        const results = await Promise.all([inTransaction(db, work('a')), inTransaction(db, work('b'))]);

        expect(results).toEqual(['a', 'b']);
        expect(steps).toEqual(['a begins', 'a ends', 'b begins', 'b ends']);
    });

    it('a failed transaction does not stop the next one', async () => {
        const failing = inTransaction(db, () => Promise.reject(new Error('boom')));
        const next = inTransaction(db, async tx => tx.insert(accounts).values(account('a')).run());

        await expect(failing).rejects.toThrow('boom');
        await expect(next).resolves.toBeDefined();
        expect(await db.select().from(accounts).all()).toHaveLength(1);
    });
});
