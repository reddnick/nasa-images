import { Inject, Injectable } from '@nestjs/common';
import { and, eq, lte, ne } from 'drizzle-orm';

import { type AppDatabase, DATABASE } from '../../database/database.js';

import { sessions, type SessionRow } from './auth.tables.js';
import { SessionEntity } from './session.entity.js';

/** The only place that reads or writes `sessions`. */
@Injectable()
export class SessionRepository {
    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    async create(session: SessionRow): Promise<SessionEntity> {
        const row = await this.db.insert(sessions).values(session).returning().get();
        return SessionEntity.from(row);
    }

    async findByTokenHash(tokenHash: string): Promise<SessionEntity | null> {
        const row = await this.db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).get();
        return row ? SessionEntity.from(row) : null;
    }

    async touch(tokenHash: string, lastUsedAt: Date, expiresAt: Date): Promise<void> {
        await this.db.update(sessions).set({ lastUsedAt, expiresAt }).where(eq(sessions.tokenHash, tokenHash)).run();
    }

    async delete(tokenHash: string): Promise<boolean> {
        const result = await this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
        return result.rowsAffected > 0;
    }

    /** FR-013, FR-015: every session of the account except the one kept. Returns how many ended. */
    async deleteOthers(accountId: string, keptTokenHash: string): Promise<number> {
        const result = await this.db
            .delete(sessions)
            .where(and(eq(sessions.accountId, accountId), ne(sessions.tokenHash, keptTokenHash)))
            .run();
        return result.rowsAffected;
    }

    async countForAccount(accountId: string): Promise<number> {
        const rows = await this.db
            .select({ tokenHash: sessions.tokenHash })
            .from(sessions)
            .where(eq(sessions.accountId, accountId))
            .all();
        return rows.length;
    }

    /** FR-008: rows whose expiry has passed. Returns how many were deleted. */
    async deleteExpired(now: Date): Promise<number> {
        const result = await this.db.delete(sessions).where(lte(sessions.expiresAt, now)).run();
        return result.rowsAffected;
    }
}
