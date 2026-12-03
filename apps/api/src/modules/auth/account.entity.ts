import type { AccountRow } from './auth.tables.js';

/** One person's key to their synced data (spec «Key Entities»). */
export class AccountEntity {
    private constructor(
        readonly id: string,
        readonly email: string,
        /** Never leaves the service layer — the view has no such field (FR-018). */
        readonly passwordHash: string,
        readonly createdAt: Date,
        readonly lastSignInAt: Date,
    ) {}

    static from(row: AccountRow): AccountEntity {
        return new AccountEntity(row.id, row.email, row.passwordHash, row.createdAt, row.lastSignInAt);
    }
}
