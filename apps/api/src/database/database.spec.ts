import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type Client, createClient } from '@libsql/client';
import { HttpStatus, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { AppException } from '../common/errors/app.exception.js';
import { accounts } from '../modules/auth/auth.tables.js';

import { type AppDatabase, boundedQuery, inTransaction, openDatabase } from './database.js';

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

const CONTEXT = { operation: 'test.write' } as const;

/** `target[property]`, a method bound to `target` (its private fields need the real `this`). */
function forward(target: object, property: string | symbol): unknown {
    const value: unknown = Reflect.get(target, property, target);
    if (typeof value !== 'function') return value;
    const bound: unknown = value.bind(target);
    return bound;
}

/** A client whose `method` never settles once `isArmed()` says so: a Turso call stuck on the network. */
function stuck(client: Client, method: 'transaction' | 'execute', isArmed: () => boolean): Client {
    return new Proxy(client, {
        get(target, property) {
            if (property === method && isArmed()) return () => new Promise<never>(() => undefined);
            return forward(target, property);
        },
    });
}

/** A client whose transactions fail to roll back. */
function brokenRollback(client: Client): Client {
    return new Proxy(client, {
        get(target, property) {
            if (property !== 'transaction') {
                return forward(target, property);
            }
            return async (...args: Parameters<Client['transaction']>) => {
                const tx = await target.transaction(...args);
                return new Proxy(tx, {
                    get(inner, name) {
                        if (name === 'rollback') return () => Promise.reject(new Error('rollback broke'));
                        return forward(inner, name);
                    },
                });
            };
        },
    });
}

describe('database deadlines (review of chore/deploy, CRITICAL 1, MEDIUM 6)', () => {
    let dir: string;
    let db: AppDatabase | undefined;
    let opened: number;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'api-db-'));
        opened = 0;
    });
    afterEach(() => {
        vi.restoreAllMocks();
        db?.$client.close();
        db = undefined;
        rmSync(dir, { recursive: true, force: true });
    });

    /** A file database whose first client gets `method` stuck after the opening; the clients after it are healthy. */
    async function openWithStuckFirstClient(method: 'transaction' | 'execute'): Promise<AppDatabase> {
        let isArmed = false;
        const opening = await openDatabase(`file:${join(dir, 'api.sqlite')}`, {
            timeoutMs: 100,
            createClient: config => {
                opened++;
                const client = createClient(config);
                return opened === 1 ? stuck(client, method, () => isArmed) : client;
            },
        });
        isArmed = true;
        db = opening;
        return opening;
    }

    const account = (id: string): typeof accounts.$inferInsert => ({
        id,
        email: `${id}@example.com`,
        passwordHash: 'scrypt$x',
        createdAt: new Date(0),
        lastSignInAt: new Date(0),
    });

    it('a transaction that never settles fails with 503 database.unavailable at the deadline, and the next one runs', async () => {
        const errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const stalled = await openWithStuckFirstClient('transaction');

        const failure = await inTransaction(stalled, { operation: 'sync.push', accountId: 'acc-1' }, async tx => {
            await tx.insert(accounts).values(account('a')).run();
        }).catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(AppException);
        expect(failure instanceof AppException && [failure.getStatus(), failure.code]).toEqual([
            HttpStatus.SERVICE_UNAVAILABLE,
            'database.unavailable',
        ]);
        expect(errors).toHaveBeenCalledWith(
            expect.stringMatching(/sync\.push for account acc-1 timed out after 100 ms/),
        );
        // The stuck client was replaced: the queue moves on and the next transaction commits.
        await inTransaction(stalled, CONTEXT, async tx => tx.insert(accounts).values(account('b')).run());
        expect((await stalled.select().from(accounts).all()).map(row => row.id)).toEqual(['b']);
        expect(opened).toBe(2);
    });

    it('a plain query that never settles is bounded too (/health): 503 at the deadline, then a fresh client', async () => {
        vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        const stalled = await openWithStuckFirstClient('execute');

        const failure = await boundedQuery(stalled, 'health', () => stalled.get(sql`select 1`), 50).catch(
            (error: unknown) => error,
        );

        expect(failure instanceof AppException && failure.getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE);
        await expect(boundedQuery(stalled, 'health', () => stalled.get(sql`select 1`))).resolves.toBeDefined();
        expect(opened).toBe(2);
    });
});

describe('inTransaction failure logs (review of chore/deploy, MEDIUM 5)', () => {
    let db: AppDatabase;
    let errors: ReturnType<typeof vi.spyOn>;
    let debugs: ReturnType<typeof vi.spyOn>;

    beforeEach(async () => {
        db = await openDatabase(':memory:');
        errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        debugs = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        db.$client.close();
    });

    it('a failure in the work is logged with the operation and account, and passed on unchanged', async () => {
        const boom = new Error('carries user data');

        const failure = await inTransaction(db, { operation: 'sync.push', accountId: 'acc-1' }, () =>
            Promise.reject(boom),
        ).catch((error: unknown) => error);

        expect(failure).toBe(boom);
        expect(errors).toHaveBeenCalledWith('sync.push for account acc-1 failed in the work (rolled back): Error');
        // The message may carry request data: never logged.
        expect(JSON.stringify(errors.mock.calls)).not.toContain('carries user data');
    });

    it('a refusal the API means to send (4xx) is not an error in the log', async () => {
        const refusal = new AppException(HttpStatus.CONFLICT, 'sync.cursor-ahead', 'Ahead.');

        await expect(inTransaction(db, { operation: 'sync.pull' }, () => Promise.reject(refusal))).rejects.toBe(
            refusal,
        );

        expect(errors).not.toHaveBeenCalled();
        expect(debugs).toHaveBeenCalledWith(expect.stringContaining('sync.pull refused (409 sync.cursor-ahead)'));
    });

    it('a rollback that fails after the work failed is logged as such', async () => {
        const broken = await openDatabase(':memory:', { createClient: config => brokenRollback(createClient(config)) });

        const failure = await inTransaction(broken, { operation: 'account.password-change' }, () =>
            Promise.reject(new Error('work broke')),
        ).catch((error: unknown) => error);

        expect(failure).toBeInstanceOf(Error);
        expect(errors).toHaveBeenCalledWith(
            expect.stringMatching(/^account\.password-change failed in the rollback, after the work failed: Error/),
        );
        broken.$client.close();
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
        await inTransaction(db, CONTEXT, async tx => {
            await tx.insert(accounts).values(account('a')).run();
            await tx.insert(accounts).values(account('b')).run();
        });

        expect(await db.select().from(accounts).all()).toHaveLength(2);
    });

    it('rolls back everything when the work rejects, and passes the error on', async () => {
        const failing = inTransaction(db, CONTEXT, async tx => {
            await tx.insert(accounts).values(account('a')).run();
            throw new Error('boom');
        });

        await expect(failing).rejects.toThrow('boom');
        expect(await db.select().from(accounts).all()).toEqual([]);
    });

    it('runs transactions started together one after another, in the order they were asked for', async () => {
        const steps: string[] = [];
        const work = (name: string) => async (tx: Parameters<Parameters<typeof inTransaction>[2]>[0]) => {
            steps.push(`${name} begins`);
            await tx.run(sql`select 1`);
            await tx.insert(accounts).values(account(name)).run();
            steps.push(`${name} ends`);
            return name;
        };

        // On `:memory:` (one connection) two overlapping transactions would fail outright.
        const results = await Promise.all([
            inTransaction(db, CONTEXT, work('a')),
            inTransaction(db, CONTEXT, work('b')),
        ]);

        expect(results).toEqual(['a', 'b']);
        expect(steps).toEqual(['a begins', 'a ends', 'b begins', 'b ends']);
    });

    it('a failed transaction does not stop the next one', async () => {
        const failing = inTransaction(db, CONTEXT, () => Promise.reject(new Error('boom')));
        const next = inTransaction(db, CONTEXT, async tx => tx.insert(accounts).values(account('a')).run());

        await expect(failing).rejects.toThrow('boom');
        await expect(next).resolves.toBeDefined();
        expect(await db.select().from(accounts).all()).toHaveLength(1);
    });
});
