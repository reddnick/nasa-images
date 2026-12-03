import { Inject, Injectable } from '@nestjs/common';
import { and, eq, lte, ne } from 'drizzle-orm';

import { type AppDatabase, DATABASE } from '../../database/database.js';

import { sessions, type SessionRow } from './auth.tables.js';
import { SessionEntity } from './session.entity.js';

/** The only place that reads or writes `sessions`. */
@Injectable()
export class SessionRepository {
    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    create(session: SessionRow): Promise<SessionEntity> {
        const row = this.db.insert(sessions).values(session).returning().get();
        return Promise.resolve(SessionEntity.from(row));
    }

    findByTokenHash(tokenHash: string): Promise<SessionEntity | null> {
        const row = this.db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).get();
        return Promise.resolve(row ? SessionEntity.from(row) : null);
    }

    touch(tokenHash: string, lastUsedAt: Date, expiresAt: Date): Promise<void> {
        this.db.update(sessions).set({ lastUsedAt, expiresAt }).where(eq(sessions.tokenHash, tokenHash)).run();
        return Promise.resolve();
    }

    delete(tokenHash: string): Promise<boolean> {
        const result = this.db.delete(sessions).where(eq(sessions.tokenHash, tokenHash)).run();
        return Promise.resolve(result.changes > 0);
    }

    /** FR-013, FR-015: every session of the account except the one kept. Returns how many ended. */
    deleteOthers(accountId: string, keptTokenHash: string): Promise<number> {
        const result = this.db
            .delete(sessions)
            .where(and(eq(sessions.accountId, accountId), ne(sessions.tokenHash, keptTokenHash)))
            .run();
        return Promise.resolve(result.changes);
    }

    countForAccount(accountId: string): Promise<number> {
        const rows = this.db
            .select({ tokenHash: sessions.tokenHash })
            .from(sessions)
            .where(eq(sessions.accountId, accountId))
            .all();
        return Promise.resolve(rows.length);
    }

    /** FR-008: rows whose expiry has passed. Returns how many were deleted. */
    deleteExpired(now: Date): Promise<number> {
        const result = this.db.delete(sessions).where(lte(sessions.expiresAt, now)).run();
        return Promise.resolve(result.changes);
    }
}
