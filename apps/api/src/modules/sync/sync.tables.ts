import type { PolygonRecord } from '@nasa-search/contracts';
import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// The one deep import across domains: drizzle-kit loads every `*.tables.ts`
// on its own, under CommonJS, and the auth `index.ts` would drag in the
// whole Nest module graph (it fails on `import.meta`). Table files import
// only table files.
import { accounts } from '../auth/auth.tables.js';

// Plan § Data model. Times are integer milliseconds on the server's clock
// (ADR-0009). Every row cascades from `accounts.id` (FR-023, SC-009); nothing
// else ever deletes an item row (FR-025).

// Column builders shared by the tables below, as Drizzle documents for reused columns.
const accountId = text('account_id')
    .notNull()
    .references(() => accounts.id, { onDelete: 'cascade' });

/** The columns every item table has: the version's place in the account's order, its time and origin. */
const versionColumns = {
    accountId,
    /** FR-009: `sync_accounts.last_seq + 1` when this version landed; 0 = never pulled (an image placeholder). */
    seq: integer('seq').notNull(),
    /** FR-011, FR-014: the version's effective time (ADR-0009). */
    effectiveAt: integer('effective_at').notNull(),
    /** FR-015: the change that produced this version. */
    changeId: text('change_id').notNull(),
    /** FR-012: a tombstone — the key stays, the data columns are null. */
    removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
};

/** One per account, created on its first push: the change order and the history's range marker. */
export const syncAccounts = sqliteTable('sync_accounts', {
    accountId: text('account_id')
        .primaryKey()
        .references(() => accounts.id, { onDelete: 'cascade' }),
    lastSeq: integer('last_seq').notNull().default(0),
    /** FR-012: effective time of the latest "history cleared". */
    historyClearedAt: integer('history_cleared_at'),
    /** FR-014: `seq` of that clear, for the `baseCursor` floor. */
    historyClearedSeq: integer('history_cleared_seq'),
});

/** A remembered phrase (query-history) by its normalised text. */
export const syncPhrases = sqliteTable(
    'sync_phrases',
    {
        ...versionColumns,
        phrase: text('phrase').notNull(),
        firstUsedAt: real('first_used_at'),
        lastUsedAt: real('last_used_at'),
        useCount: real('use_count'),
        openCount: real('open_count'),
        lastMatchCount: real('last_match_count'),
    },
    table => [
        primaryKey({ columns: [table.accountId, table.phrase] }),
        index('sync_phrases_seq_idx').on(table.accountId, table.seq),
    ],
);

/**
 * An annotated image by the library's id; never tombstoned. A row whose
 * frame is null is a placeholder that only holds a "remove all polygons"
 * marker for an image the account has not seen yet (seq 0, never pulled).
 */
export const syncImages = sqliteTable(
    'sync_images',
    {
        ...versionColumns,
        imageId: text('image_id').notNull(),
        frameWidth: real('frame_width'),
        frameHeight: real('frame_height'),
        /** FR-007: named in the combine and trim messages. */
        title: text('title'),
        /** FR-027: live polygons on the image, kept in step in the same transaction. */
        livePolygons: integer('live_polygons').notNull().default(0),
        /** FR-012: effective time of the latest "remove all polygons". */
        polygonsClearedAt: integer('polygons_cleared_at'),
        /** FR-014: `seq` of that clear. */
        polygonsClearedSeq: integer('polygons_cleared_seq'),
    },
    table => [
        primaryKey({ columns: [table.accountId, table.imageId] }),
        index('sync_images_seq_idx').on(table.accountId, table.seq),
        index('sync_images_live_polygons_idx').on(table.accountId, table.livePolygons),
    ],
);

/** A polygon by its generated id; its image never changes. */
export const syncPolygons = sqliteTable(
    'sync_polygons',
    {
        ...versionColumns,
        polygonId: text('polygon_id').notNull(),
        imageId: text('image_id').notNull(),
        vertices: text('vertices', { mode: 'json' }).$type<PolygonRecord['vertices']>(),
        rotation: real('rotation'),
        colorIndex: integer('color_index'),
        order: integer('order'),
        createdAt: real('created_at'),
        /** FR-006: the "most recently changed" key — the effective time of the last put. */
        changedAt: real('changed_at'),
    },
    table => [
        primaryKey({ columns: [table.accountId, table.polygonId] }),
        index('sync_polygons_seq_idx').on(table.accountId, table.seq),
        index('sync_polygons_image_idx').on(table.accountId, table.imageId, table.removed),
    ],
);

/** FR-015, FR-019: the answer to every applied or superseded change id, kept 90 days. */
export const syncReceipts = sqliteTable(
    'sync_receipts',
    {
        accountId,
        changeId: text('change_id').notNull(),
        outcome: text('outcome', { enum: ['applied', 'superseded'] }).notNull(),
        /** The item the answer's record is read from; null for the range clears, which answer without one. */
        kind: text('kind', { enum: ['phrase', 'image', 'polygon'] }),
        key: text('key'),
        appliedAt: integer('applied_at').notNull(),
    },
    table => [
        primaryKey({ columns: [table.accountId, table.changeId] }),
        index('sync_receipts_applied_at_idx').on(table.appliedAt),
    ],
);

export type SyncAccountRow = typeof syncAccounts.$inferSelect;
export type SyncPhraseRow = typeof syncPhrases.$inferSelect;
export type SyncImageRow = typeof syncImages.$inferSelect;
export type SyncPolygonRow = typeof syncPolygons.$inferSelect;
export type SyncReceiptRow = typeof syncReceipts.$inferSelect;
