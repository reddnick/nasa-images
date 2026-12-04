import type { SessionRow } from './auth.tables.js';

/** Proof that one browser profile is signed in to one account (spec «Key Entities»). */
export class SessionEntity {
    private constructor(
        readonly tokenHash: string,
        readonly accountId: string,
        readonly createdAt: Date,
        readonly lastUsedAt: Date,
        readonly expiresAt: Date,
    ) {}

    static from(row: SessionRow): SessionEntity {
        return new SessionEntity(row.tokenHash, row.accountId, row.createdAt, row.lastUsedAt, row.expiresAt);
    }

    /** FR-008: a session is refused from its expiry time on. */
    isExpiredAt(now: Date): boolean {
        return now.getTime() >= this.expiresAt.getTime();
    }
}
