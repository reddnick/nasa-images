import { Inject, Injectable } from '@nestjs/common';
import { and, eq, ne } from 'drizzle-orm';

import { type AppDatabase, DATABASE, inTransaction } from '../../database/database.js';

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
    async create(account: NewAccount): Promise<AccountEntity | null> {
        const [row] = await this.db
            .insert(accounts)
            .values({ ...account, lastSignInAt: account.createdAt })
            .onConflictDoNothing({ target: accounts.email })
            .returning()
            .all();
        return row ? AccountEntity.from(row) : null;
    }

    async findById(id: string): Promise<AccountEntity | null> {
        const row = await this.db.select().from(accounts).where(eq(accounts.id, id)).get();
        return row ? AccountEntity.from(row) : null;
    }

    async findByEmail(email: string): Promise<AccountEntity | null> {
        const row = await this.db.select().from(accounts).where(eq(accounts.email, email)).get();
        return row ? AccountEntity.from(row) : null;
    }

    async recordSignIn(id: string, at: Date): Promise<void> {
        await this.db.update(accounts).set({ lastSignInAt: at }).where(eq(accounts.id, id)).run();
    }

    async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
        await this.db.update(accounts).set({ passwordHash }).where(eq(accounts.id, id)).run();
    }

    /**
     * FR-015: the new password and the end of every other session commit
     * together or not at all — a failure in between must not leave the old
     * sessions alive under a new password. Returns how many sessions ended.
     */
    replacePasswordEndingOtherSessions(id: string, passwordHash: string, keptTokenHash: string): Promise<number> {
        return inTransaction(this.db, { operation: 'account.password-change', accountId: id }, async tx => {
            await tx.update(accounts).set({ passwordHash }).where(eq(accounts.id, id)).run();
            const ended = await tx
                .delete(sessions)
                .where(and(eq(sessions.accountId, id), ne(sessions.tokenHash, keptTokenHash)))
                .run();
            return ended.rowsAffected;
        });
    }

    /** FR-016: one statement; sessions (and later synced data) go by `ON DELETE CASCADE`. */
    async delete(id: string): Promise<boolean> {
        const result = await this.db.delete(accounts).where(eq(accounts.id, id)).run();
        return result.rowsAffected > 0;
    }
}
