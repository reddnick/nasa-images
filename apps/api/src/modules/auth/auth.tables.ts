import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * FR-021: an account stores only its email, the password in unreadable form,
 * the creation time and the last sign-in time.
 */
export const accounts = sqliteTable('accounts', {
    id: text('id').primaryKey(),
    /** FR-002: trimmed and lower-cased before it gets here; unique. */
    email: text('email').notNull().unique(),
    /** FR-018: `scrypt$N$r$p$salt$key` (ADR-0008). */
    passwordHash: text('password_hash').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    lastSignInAt: integer('last_sign_in_at', { mode: 'timestamp_ms' }).notNull(),
});

/**
 * FR-008, FR-021: each session with its creation, last use and expiry times.
 * Only the token's hash is stored (ADR-0007); deleting the account deletes
 * its sessions (FR-016).
 */
export const sessions = sqliteTable(
    'sessions',
    {
        tokenHash: text('token_hash').primaryKey(),
        accountId: text('account_id')
            .notNull()
            .references(() => accounts.id, { onDelete: 'cascade' }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
        lastUsedAt: integer('last_used_at', { mode: 'timestamp_ms' }).notNull(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    },
    table => [
        index('sessions_account_id_idx').on(table.accountId),
        index('sessions_expires_at_idx').on(table.expiresAt),
    ],
);

export type AccountRow = typeof accounts.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
