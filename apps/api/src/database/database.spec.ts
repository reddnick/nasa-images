import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type AppDatabase, openDatabase } from './database.js';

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

    it('security review: creates a file-backed database readable and writable by the owner only (0600)', () => {
        const file = join(dir, 'nested', 'api.sqlite');

        db = openDatabase(file);

        expect(modeOf(file).toString(8)).toBe('600');
        // The WAL and shared-memory files hold the same rows; SQLite gives them the database file's mode.
        for (const sidecar of [`${file}-wal`, `${file}-shm`]) expect(modeOf(sidecar).toString(8)).toBe('600');
    });

    it('security review: tightens a database file that already exists with wider permissions', () => {
        const file = join(dir, 'api.sqlite');
        writeFileSync(file, '');
        chmodSync(file, 0o644);

        db = openDatabase(file);

        expect(modeOf(file).toString(8)).toBe('600');
    });

    it('opens an in-memory database with the schema and foreign keys on', () => {
        db = openDatabase(':memory:');

        expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1);
        expect(db.$client.prepare("SELECT name FROM sqlite_master WHERE name = 'accounts'").get()).toBeDefined();
    });
});
