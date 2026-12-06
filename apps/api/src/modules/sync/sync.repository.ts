import type { ImageRecord, PhraseRecord, PolygonRecord, SyncRecord } from '@nasa-search/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, gt, lt, sql } from 'drizzle-orm';

import { LogSafeError } from '../../common/errors/log-safe.error.js';
import { type AppDatabase, type AppTransaction, DATABASE, inTransaction } from '../../database/database.js';

import type {
    ItemRef,
    Marker,
    NewVersion,
    Receipt,
    StoredImage,
    StoredPhrase,
    StoredPolygon,
    StoredVersion,
} from './sync.models.js';
import {
    type SyncImageRow,
    syncAccounts,
    syncImages,
    syncPhrases,
    type SyncPhraseRow,
    syncPolygons,
    type SyncPolygonRow,
    syncReceipts,
} from './sync.tables.js';

/**
 * A stored row whose data columns are null although it is not a tombstone: the database was written by hand.
 * Its message names the table only, so it is logged whole (`LogSafeError`).
 */
class CorruptRowError extends LogSafeError {
    constructor(table: string) {
        super(`${table}: a live row without its data`);
        this.name = 'CorruptRowError';
    }
}

function markerOf(at: number | null, seq: number | null): Marker | null {
    return at === null || seq === null ? null : { at, seq };
}

function phraseRecordOf(row: SyncPhraseRow): PhraseRecord | null {
    if (row.removed) return null;
    const { firstUsedAt, lastUsedAt, useCount, openCount, lastMatchCount } = row;
    if (firstUsedAt === null || lastUsedAt === null || useCount === null || openCount === null) {
        throw new CorruptRowError('sync_phrases');
    }
    if (lastMatchCount === null) throw new CorruptRowError('sync_phrases');
    return { phrase: row.phrase, firstUsedAt, lastUsedAt, useCount, openCount, lastMatchCount };
}

function imageRecordOf(row: SyncImageRow): ImageRecord | null {
    const { frameWidth, frameHeight, title } = row;
    if (frameWidth === null || frameHeight === null) return null;
    return title === null
        ? { id: row.imageId, frameWidth, frameHeight }
        : { id: row.imageId, frameWidth, frameHeight, title };
}

function polygonRecordOf(row: SyncPolygonRow): PolygonRecord | null {
    if (row.removed) return null;
    const { vertices, rotation, colorIndex, order, createdAt, changedAt } = row;
    if (vertices === null || rotation === null || colorIndex === null || order === null) {
        throw new CorruptRowError('sync_polygons');
    }
    if (createdAt === null || changedAt === null) throw new CorruptRowError('sync_polygons');
    return { id: row.polygonId, imageId: row.imageId, vertices, rotation, colorIndex, order, createdAt, changedAt };
}

function storedPhraseOf(row: SyncPhraseRow): StoredPhrase {
    return {
        key: row.phrase,
        seq: row.seq,
        effectiveAt: row.effectiveAt,
        removed: row.removed,
        record: phraseRecordOf(row),
    };
}

function storedImageOf(row: SyncImageRow): StoredImage {
    return {
        key: row.imageId,
        seq: row.seq,
        effectiveAt: row.effectiveAt,
        removed: false,
        record: imageRecordOf(row),
        livePolygons: row.livePolygons,
        polygonsCleared: markerOf(row.polygonsClearedAt, row.polygonsClearedSeq),
    };
}

function storedPolygonOf(row: SyncPolygonRow): StoredPolygon {
    return {
        key: row.polygonId,
        imageId: row.imageId,
        seq: row.seq,
        effectiveAt: row.effectiveAt,
        removed: row.removed,
        record: polygonRecordOf(row),
    };
}

function phraseSyncRecordOf(row: SyncPhraseRow): SyncRecord {
    const record = phraseRecordOf(row);
    return record === null
        ? { seq: row.seq, kind: 'phrase', key: row.phrase, removed: true }
        : { seq: row.seq, kind: 'phrase', key: row.phrase, removed: false, phrase: record };
}

function imageSyncRecordOf(row: SyncImageRow): SyncRecord | null {
    const record = imageRecordOf(row);
    return record === null ? null : { seq: row.seq, kind: 'image', key: row.imageId, image: record };
}

function polygonSyncRecordOf(row: SyncPolygonRow): SyncRecord {
    const record = polygonRecordOf(row);
    return record === null
        ? { seq: row.seq, kind: 'polygon', key: row.polygonId, removed: true, imageId: row.imageId }
        : { seq: row.seq, kind: 'polygon', key: row.polygonId, removed: false, polygon: record };
}

/**
 * One account's sync rows inside one transaction. Every query is scoped to
 * that account (FR-004, SC-007); the account id never comes from a request
 * body. Every method is one or two awaited statements of the transaction;
 * the caller awaits each before the next, so the push keeps its order
 * (ADR-0014).
 */
export class AccountSyncStore {
    constructor(
        private readonly tx: AppTransaction,
        private readonly accountId: string,
    ) {}

    // --- order and markers --------------------------------------------------

    /** The account's latest `seq`; 0 before its first push. */
    async lastSeq(): Promise<number> {
        const row = await this.tx
            .select({ lastSeq: syncAccounts.lastSeq })
            .from(syncAccounts)
            .where(eq(syncAccounts.accountId, this.accountId))
            .get();
        return row?.lastSeq ?? 0;
    }

    /** FR-009: the next number of the account's change order, created with the account's row on first use. */
    async nextSeq(): Promise<number> {
        await this.ensureAccount();
        const row = await this.tx
            .update(syncAccounts)
            .set({ lastSeq: sql`${syncAccounts.lastSeq} + 1` })
            .where(eq(syncAccounts.accountId, this.accountId))
            .returning({ lastSeq: syncAccounts.lastSeq })
            .get();
        if (row === undefined) throw new Error('sync_accounts: the row just ensured is missing');
        return row.lastSeq;
    }

    async historyCleared(): Promise<Marker | null> {
        const row = await this.tx.select().from(syncAccounts).where(eq(syncAccounts.accountId, this.accountId)).get();
        return row ? markerOf(row.historyClearedAt, row.historyClearedSeq) : null;
    }

    async setHistoryCleared(marker: Marker): Promise<void> {
        await this.ensureAccount();
        await this.tx
            .update(syncAccounts)
            .set({ historyClearedAt: marker.at, historyClearedSeq: marker.seq })
            .where(eq(syncAccounts.accountId, this.accountId))
            .run();
    }

    // --- phrases -------------------------------------------------------------

    async phrase(key: string): Promise<StoredPhrase | null> {
        const row = await this.tx
            .select()
            .from(syncPhrases)
            .where(and(eq(syncPhrases.accountId, this.accountId), eq(syncPhrases.phrase, key)))
            .get();
        return row ? storedPhraseOf(row) : null;
    }

    async putPhrase(record: PhraseRecord, version: NewVersion): Promise<void> {
        const data = {
            firstUsedAt: record.firstUsedAt,
            lastUsedAt: record.lastUsedAt,
            useCount: record.useCount,
            openCount: record.openCount,
            lastMatchCount: record.lastMatchCount,
        };
        await this.tx
            .insert(syncPhrases)
            .values({ accountId: this.accountId, phrase: record.phrase, ...version, removed: false, ...data })
            .onConflictDoUpdate({
                target: [syncPhrases.accountId, syncPhrases.phrase],
                set: { ...version, removed: false, ...data },
            })
            .run();
    }

    async removePhrase(key: string, version: NewVersion): Promise<void> {
        const data = { firstUsedAt: null, lastUsedAt: null, useCount: null, openCount: null, lastMatchCount: null };
        await this.tx
            .insert(syncPhrases)
            .values({ accountId: this.accountId, phrase: key, ...version, removed: true, ...data })
            .onConflictDoUpdate({
                target: [syncPhrases.accountId, syncPhrases.phrase],
                set: { ...version, removed: true, ...data },
            })
            .run();
    }

    /** Live phrases, least recently changed first (`effective_at`, then the phrase) — the cap's order (FR-006). */
    async livePhrases(): Promise<StoredVersion[]> {
        const rows = await this.tx
            .select()
            .from(syncPhrases)
            .where(and(eq(syncPhrases.accountId, this.accountId), eq(syncPhrases.removed, false)))
            .orderBy(asc(syncPhrases.effectiveAt), asc(syncPhrases.phrase))
            .all();
        return rows.map(storedPhraseOf);
    }

    // --- images --------------------------------------------------------------

    async image(imageId: string): Promise<StoredImage | null> {
        const row = await this.tx
            .select()
            .from(syncImages)
            .where(and(eq(syncImages.accountId, this.accountId), eq(syncImages.imageId, imageId)))
            .get();
        return row ? storedImageOf(row) : null;
    }

    /** A new version of the image's frame and title; its polygon count and marker stay. */
    async putImage(record: ImageRecord, version: NewVersion): Promise<void> {
        const data = { frameWidth: record.frameWidth, frameHeight: record.frameHeight, title: record.title ?? null };
        await this.tx
            .insert(syncImages)
            .values({ accountId: this.accountId, imageId: record.id, ...version, ...data })
            .onConflictDoUpdate({ target: [syncImages.accountId, syncImages.imageId], set: { ...version, ...data } })
            .run();
    }

    /** FR-012: moves the image's "remove all polygons" marker; an unseen image gets a placeholder row. */
    async markPolygonsCleared(imageId: string, marker: Marker): Promise<void> {
        const set = { polygonsClearedAt: marker.at, polygonsClearedSeq: marker.seq };
        await this.tx
            .insert(syncImages)
            .values({ accountId: this.accountId, imageId, seq: 0, effectiveAt: 0, changeId: '', ...set })
            .onConflictDoUpdate({ target: [syncImages.accountId, syncImages.imageId], set })
            .run();
    }

    /** FR-027: keeps the image's live polygon count in step with its polygons. */
    async addLivePolygons(imageId: string, delta: number): Promise<void> {
        await this.tx
            .update(syncImages)
            .set({ livePolygons: sql`${syncImages.livePolygons} + ${delta}` })
            .where(and(eq(syncImages.accountId, this.accountId), eq(syncImages.imageId, imageId)))
            .run();
    }

    /** FR-027: images that hold at least one live polygon. */
    async annotatedImageCount(): Promise<number> {
        const row = await this.tx
            .select({ images: count() })
            .from(syncImages)
            .where(and(eq(syncImages.accountId, this.accountId), gt(syncImages.livePolygons, 0)))
            .get();
        return row?.images ?? 0;
    }

    // --- polygons ------------------------------------------------------------

    async polygon(polygonId: string): Promise<StoredPolygon | null> {
        const row = await this.tx
            .select()
            .from(syncPolygons)
            .where(and(eq(syncPolygons.accountId, this.accountId), eq(syncPolygons.polygonId, polygonId)))
            .get();
        return row ? storedPolygonOf(row) : null;
    }

    async putPolygon(record: PolygonRecord, version: NewVersion): Promise<void> {
        const data = {
            vertices: record.vertices,
            rotation: record.rotation,
            colorIndex: record.colorIndex,
            order: record.order,
            createdAt: record.createdAt,
            changedAt: record.changedAt,
        };
        await this.tx
            .insert(syncPolygons)
            .values({
                accountId: this.accountId,
                polygonId: record.id,
                imageId: record.imageId,
                ...version,
                removed: false,
                ...data,
            })
            .onConflictDoUpdate({
                target: [syncPolygons.accountId, syncPolygons.polygonId],
                set: { ...version, removed: false, ...data },
            })
            .run();
    }

    async removePolygon(polygonId: string, imageId: string, version: NewVersion): Promise<void> {
        const data = {
            vertices: null,
            rotation: null,
            colorIndex: null,
            order: null,
            createdAt: null,
            changedAt: null,
        };
        await this.tx
            .insert(syncPolygons)
            .values({ accountId: this.accountId, polygonId, imageId, ...version, removed: true, ...data })
            .onConflictDoUpdate({
                target: [syncPolygons.accountId, syncPolygons.polygonId],
                set: { ...version, removed: true, ...data },
            })
            .run();
    }

    /** An image's live polygons, least recently changed first (`changed_at`, then the id) — the cap's order (FR-006). */
    async livePolygons(imageId: string): Promise<StoredPolygon[]> {
        const rows = await this.tx
            .select()
            .from(syncPolygons)
            .where(
                and(
                    eq(syncPolygons.accountId, this.accountId),
                    eq(syncPolygons.imageId, imageId),
                    eq(syncPolygons.removed, false),
                ),
            )
            .orderBy(asc(syncPolygons.changedAt), asc(syncPolygons.polygonId))
            .all();
        return rows.map(storedPolygonOf);
    }

    // --- receipts ------------------------------------------------------------

    async receipt(changeId: string): Promise<Receipt | null> {
        const row = await this.tx
            .select()
            .from(syncReceipts)
            .where(and(eq(syncReceipts.accountId, this.accountId), eq(syncReceipts.changeId, changeId)))
            .get();
        if (!row) return null;
        const item = row.kind === null || row.key === null ? null : { kind: row.kind, key: row.key };
        return { changeId: row.changeId, outcome: row.outcome, item, appliedAt: row.appliedAt };
    }

    async writeReceipt(receipt: Receipt): Promise<void> {
        await this.tx
            .insert(syncReceipts)
            .values({
                accountId: this.accountId,
                changeId: receipt.changeId,
                outcome: receipt.outcome,
                kind: receipt.item?.kind ?? null,
                key: receipt.item?.key ?? null,
                appliedAt: receipt.appliedAt,
            })
            .run();
    }

    // --- records -------------------------------------------------------------

    /** The current record of one item, as a pull would return it; null for an unknown item or a placeholder. */
    async record(item: ItemRef): Promise<SyncRecord | null> {
        switch (item.kind) {
            case 'phrase': {
                const row = await this.tx
                    .select()
                    .from(syncPhrases)
                    .where(and(eq(syncPhrases.accountId, this.accountId), eq(syncPhrases.phrase, item.key)))
                    .get();
                return row ? phraseSyncRecordOf(row) : null;
            }
            case 'image': {
                const row = await this.tx
                    .select()
                    .from(syncImages)
                    .where(and(eq(syncImages.accountId, this.accountId), eq(syncImages.imageId, item.key)))
                    .get();
                return row ? imageSyncRecordOf(row) : null;
            }
            case 'polygon': {
                const row = await this.tx
                    .select()
                    .from(syncPolygons)
                    .where(and(eq(syncPolygons.accountId, this.accountId), eq(syncPolygons.polygonId, item.key)))
                    .get();
                return row ? polygonSyncRecordOf(row) : null;
            }
        }
    }

    /**
     * FR-009: every record — live or tombstone — with `seq > since`, in `seq`
     * order, at most `limit`. Each table is read in `seq` order up to `limit`
     * on its `(account_id, seq)` index and the three runs are merged: the
     * first `limit` of the merge are the first `limit` of the union.
     * Placeholders (seq 0) are never listed.
     */
    async recordsAfter(since: number, limit: number): Promise<SyncRecord[]> {
        const phrases = (
            await this.tx
                .select()
                .from(syncPhrases)
                .where(and(eq(syncPhrases.accountId, this.accountId), gt(syncPhrases.seq, since)))
                .orderBy(asc(syncPhrases.seq))
                .limit(limit)
                .all()
        ).map(phraseSyncRecordOf);
        const images = (
            await this.tx
                .select()
                .from(syncImages)
                .where(and(eq(syncImages.accountId, this.accountId), gt(syncImages.seq, since)))
                .orderBy(asc(syncImages.seq))
                .limit(limit)
                .all()
        )
            .map(imageSyncRecordOf)
            .filter(record => record !== null);
        const polygons = (
            await this.tx
                .select()
                .from(syncPolygons)
                .where(and(eq(syncPolygons.accountId, this.accountId), gt(syncPolygons.seq, since)))
                .orderBy(asc(syncPolygons.seq))
                .limit(limit)
                .all()
        ).map(polygonSyncRecordOf);
        return [...phrases, ...images, ...polygons].sort((a, b) => a.seq - b.seq).slice(0, limit);
    }

    private async ensureAccount(): Promise<void> {
        await this.tx.insert(syncAccounts).values({ accountId: this.accountId }).onConflictDoNothing().run();
    }
}

/** The only place that reads or writes the sync tables (plan § Data model). */
@Injectable()
export class SyncRepository {
    constructor(@Inject(DATABASE) private readonly db: AppDatabase) {}

    /**
     * Runs `work` on the account's rows in one write transaction: all of it
     * commits, or — when it throws or rejects — none of it (FR-015).
     * Transactions run one at a time (`inTransaction`, ADR-0014).
     */
    transaction<T>(
        accountId: string,
        work: (store: AccountSyncStore) => Promise<T>,
        operation = 'sync.transaction',
    ): Promise<T> {
        return inTransaction(this.db, { operation, accountId }, tx => work(new AccountSyncStore(tx, accountId)));
    }

    /** FR-015 (ADR-0009): deletes receipts answered before `before`, of every account. Returns how many. */
    async deleteReceiptsBefore(before: number): Promise<number> {
        const result = await this.db.delete(syncReceipts).where(lt(syncReceipts.appliedAt, before)).run();
        return result.rowsAffected;
    }
}
