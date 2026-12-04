import { Inject, Injectable } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';

import { type AppDatabase, DATABASE } from '../../database/database.js';

import { AccountEntity } from './account.entity.js';
import { accounts, sessions } from './auth.tables.js';

export interface NewAccount {
    readonly id: string;
    readonly email: string;
    readonly passwordHash: string;
    readonly createdAt: Date;
}

/** The only place that reads or writes `accounts`. */
@Injectable()
export class AccountRepository {
    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    /** `null` when the email is already registered (FR-002 — one account per email). */
    create(account: NewAccount): Promise<AccountEntity | null> {
        const [row] = this.db
            .insert(accounts)
            .values({ ...account, lastSignInAt: account.createdAt })
            .onConflictDoNothing({ target: accounts.email })
            .returning()
            .all();
        return Promise.resolve(row ? AccountEntity.from(row) : null);
    }

    findById(id: string): Promise<AccountEntity | null> {
        const row = this.db.select().from(accounts).where(eq(accounts.id, id)).get();
        return Promise.resolve(row ? AccountEntity.from(row) : null);
    }

    findByEmail(email: string): Promise<AccountEntity | null> {
        const row = this.db.select().from(accounts).where(eq(accounts.email, email)).get();
        return Promise.resolve(row ? AccountEntity.from(row) : null);
    }

    recordSignIn(id: string, at: Date): Promise<void> {
        this.db.update(accounts).set({ lastSignInAt: at }).where(eq(accounts.id, id)).run();
        return Promise.resolve();
    }

    updatePasswordHash(id: string, passwordHash: string): Promise<void> {
        this.db.update(accounts).set({ passwordHash }).where(eq(accounts.id, id)).run();
        return Promise.resolve();
    }

    /**
     * FR-015: the new password and the end of every other session commit
     * together or not at all — a failure in between must not leave the old
     * sessions alive under a new password. Returns how many sessions ended.
     */
    replacePasswordEndingOtherSessions(id: string, passwordHash: string, keptTokenHash: string): Promise<number> {
        const ended = this.db.transaction(tx => {
            tx.update(accounts).set({ passwordHash }).where(eq(accounts.id, id)).run();
            return tx
                .delete(sessions)
                .where(and(eq(sessions.accountId, id), ne(sessions.tokenHash, keptTokenHash)))
                .run().changes;
        });
        return Promise.resolve(ended);
    }

    /** FR-016: one statement; sessions (and later synced data) go by `ON DELETE CASCADE`. */
    delete(id: string): Promise<boolean> {
        const result = this.db.delete(accounts).where(eq(accounts.id, id)).run();
        return Promise.resolve(result.changes > 0);
    }
}
