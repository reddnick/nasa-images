import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import Database from 'better-sqlite3';
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3';

/** The Drizzle handle every repository receives (ADR-0006). */
export type AppDatabase = BetterSQLite3Database & { $client: Database.Database };

/** Injection token of the `AppDatabase`. */
export const DATABASE = Symbol('DATABASE');

const IN_MEMORY = ':memory:';

/**
 * Opens the SQLite database at `url` (a file path, or `:memory:`) with the
 * pragmas the schema relies on: foreign keys for `ON DELETE CASCADE`
 * (auth/accounts FR-016), WAL so reads do not wait for a write.
 */
export function openDatabase(url: string): AppDatabase {
    if (url !== IN_MEMORY) mkdirSync(dirname(resolve(url)), { recursive: true });
    const client = new Database(url);
    if (url !== IN_MEMORY) client.pragma('journal_mode = WAL');
    client.pragma('foreign_keys = ON');
    return drizzle({ client });
}
