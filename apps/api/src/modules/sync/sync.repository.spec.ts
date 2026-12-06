import { randomUUID } from 'node:crypto';

import type { PhraseRecord, PolygonRecord } from '@nasa-search/contracts';

import { type AppDatabase, openDatabase } from '../../database/database.js';
import { AccountRepository } from '../auth/account.repository.js';

import type { NewVersion } from './sync.models.js';
import { type AccountSyncStore, SyncRepository } from './sync.repository.js';
import { syncAccounts, syncImages, syncPhrases, syncPolygons, syncReceipts } from './sync.tables.js';

function phrase(text: string, useCount = 1): PhraseRecord {
    return { phrase: text, firstUsedAt: 1000, lastUsedAt: 2000, useCount, openCount: 0, lastMatchCount: 12 };
}

function polygon(id: string, imageId: string, order = 0): PolygonRecord {
    return {
        id,
        imageId,
        vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 0, y: 10 },
        ],
        rotation: 15,
        colorIndex: 2,
        order,
        createdAt: 1000,
        changedAt: 1500,
    };
}

describe('SyncRepository', () => {
    let db: AppDatabase;
    let repo: SyncRepository;
    let accounts: AccountRepository;
    let ann: string;
    let bob: string;

    async function newAccount(): Promise<string> {
        const id = randomUUID();
        await accounts.create({ id, email: `${id}@example.com`, passwordHash: 'scrypt$x', createdAt: new Date(0) });
        return id;
    }

    /** A version at the next seq of the account. */
    async function next(store: AccountSyncStore, effectiveAt: number): Promise<NewVersion> {
        return { seq: await store.nextSeq(), effectiveAt, changeId: randomUUID() };
    }

    beforeEach(async () => {
        db = await openDatabase(':memory:');
        repo = new SyncRepository(db);
        accounts = new AccountRepository(db);
        ann = await newAccount();
        bob = await newAccount();
    });

    it('FR-009: gives every version of an account the next number of its own order', async () => {
        const seqs = await repo.transaction(ann, async store => [
            await store.nextSeq(),
            await store.nextSeq(),
            await store.nextSeq(),
        ]);
        const bobs = await repo.transaction(bob, async store => await store.nextSeq());

        expect(seqs).toEqual([1, 2, 3]);
        expect(bobs).toBe(1);
        expect(await repo.transaction(ann, async store => await store.lastSeq())).toBe(3);
    });

    it('FR-003: stores a phrase whole and reads it back as its record', async () => {
        await repo.transaction(
            ann,
            async store => await store.putPhrase(phrase('moon landing', 3), await next(store, 5000)),
        );

        const stored = await repo.transaction(ann, async store => await store.phrase('moon landing'));

        expect(stored).toEqual({
            key: 'moon landing',
            seq: 1,
            effectiveAt: 5000,
            removed: false,
            record: phrase('moon landing', 3),
        });
    });

    it('FR-012: a removal keeps the key, its time and seq, and drops the data', async () => {
        await repo.transaction(ann, async store => {
            await store.putPhrase(phrase('moon landing'), await next(store, 5000));
            await store.removePhrase('moon landing', await next(store, 6000));
        });

        const stored = await repo.transaction(ann, async store => await store.phrase('moon landing'));

        expect(stored).toEqual({ key: 'moon landing', seq: 2, effectiveAt: 6000, removed: true, record: null });
    });

    it('FR-004, SC-007: two accounts with the same phrase and the same polygon id never touch each other', async () => {
        const polygonId = randomUUID();
        await repo.transaction(ann, async store => {
            await store.putImage({ id: 'PIA1', frameWidth: 800, frameHeight: 600 }, await next(store, 1000));
            await store.putPolygon(polygon(polygonId, 'PIA1'), await next(store, 1000));
            await store.putPhrase(phrase('mars', 1), await next(store, 1000));
        });
        await repo.transaction(bob, async store => {
            await store.putPhrase(phrase('mars', 7), await next(store, 2000));
            await store.removePolygon(polygonId, 'PIA1', await next(store, 2000));
        });

        const annSees = await repo.transaction(ann, async store => [
            await store.phrase('mars'),
            await store.polygon(polygonId),
        ]);
        const bobSees = await repo.transaction(bob, async store => [
            await store.phrase('mars'),
            await store.polygon(polygonId),
        ]);

        expect(annSees.map(item => item?.removed)).toEqual([false, false]);
        expect(annSees[0]?.record).toEqual(phrase('mars', 1));
        expect(bobSees[0]?.record).toEqual(phrase('mars', 7));
        expect(bobSees[1]?.removed).toBe(true);
        expect(await repo.transaction(bob, async store => await store.image('PIA1'))).toBeNull();
        expect(await repo.transaction(ann, async store => await store.recordsAfter(0, 10))).toHaveLength(3);
        expect(await repo.transaction(bob, async store => await store.recordsAfter(0, 10))).toHaveLength(2);
    });

    it('FR-009: lists every record after a cursor across the three kinds, in seq order, at most the limit', async () => {
        const polygonId = randomUUID();
        await repo.transaction(ann, async store => {
            await store.putPhrase(phrase('mars'), await next(store, 1000)); // 1
            await store.putImage(
                { id: 'PIA1', frameWidth: 800, frameHeight: 600, title: 'Gale' },
                await next(store, 1000),
            ); // 2
            await store.putPolygon(polygon(polygonId, 'PIA1'), await next(store, 1000)); // 3
            await store.removePhrase('mars', await next(store, 2000)); // 4
            await store.removePolygon(polygonId, 'PIA1', await next(store, 2000)); // 5
        });

        const all = await repo.transaction(ann, async store => await store.recordsAfter(0, 10));
        const page = await repo.transaction(ann, async store => await store.recordsAfter(1, 2));

        expect(all).toEqual([
            {
                seq: 2,
                kind: 'image',
                key: 'PIA1',
                image: { id: 'PIA1', frameWidth: 800, frameHeight: 600, title: 'Gale' },
            },
            { seq: 4, kind: 'phrase', key: 'mars', removed: true },
            { seq: 5, kind: 'polygon', key: polygonId, removed: true, imageId: 'PIA1' },
        ]);
        expect(page.map(record => record.seq)).toEqual([2, 4]);
    });

    it('FR-012: a "remove all polygons" marker on an unseen image is a placeholder that is never listed', async () => {
        await repo.transaction(
            ann,
            async store => await store.markPolygonsCleared('PIA9', { at: 3000, seq: await store.nextSeq() }),
        );

        const image = await repo.transaction(ann, async store => await store.image('PIA9'));

        expect(image).toMatchObject({ record: null, livePolygons: 0, polygonsCleared: { at: 3000, seq: 1 } });
        expect(await repo.transaction(ann, async store => await store.recordsAfter(0, 10))).toEqual([]);
        expect(
            await repo.transaction(ann, async store => await store.record({ kind: 'image', key: 'PIA9' })),
        ).toBeNull();
    });

    it('FR-012: an image put over a placeholder keeps its marker and becomes listed', async () => {
        await repo.transaction(ann, async store => {
            await store.markPolygonsCleared('PIA9', { at: 3000, seq: await store.nextSeq() });
            await store.putImage({ id: 'PIA9', frameWidth: 640, frameHeight: 480 }, await next(store, 4000));
        });

        const image = await repo.transaction(ann, async store => await store.image('PIA9'));

        expect(image).toMatchObject({
            seq: 2,
            record: { id: 'PIA9', frameWidth: 640, frameHeight: 480 },
            polygonsCleared: { at: 3000, seq: 1 },
        });
    });

    it('FR-027: counts the images that hold a live polygon', async () => {
        await repo.transaction(ann, async store => {
            await store.putImage({ id: 'PIA1', frameWidth: 800, frameHeight: 600 }, await next(store, 1000));
            await store.putImage({ id: 'PIA2', frameWidth: 800, frameHeight: 600 }, await next(store, 1000));
            await store.addLivePolygons('PIA1', 2);
            await store.addLivePolygons('PIA2', 1);
            await store.addLivePolygons('PIA2', -1);
        });

        expect(await repo.transaction(ann, async store => await store.annotatedImageCount())).toBe(1);
        expect(await repo.transaction(bob, async store => await store.annotatedImageCount())).toBe(0);
    });

    it('FR-006: lists an image’s live polygons least recently changed first, and the live phrases likewise', async () => {
        const [a, b, c] = [randomUUID(), randomUUID(), randomUUID()];
        await repo.transaction(ann, async store => {
            await store.putPolygon({ ...polygon(a, 'PIA1'), changedAt: 3000 }, await next(store, 3000));
            await store.putPolygon({ ...polygon(b, 'PIA1'), changedAt: 1000 }, await next(store, 1000));
            await store.putPolygon({ ...polygon(c, 'PIA1'), changedAt: 2000 }, await next(store, 2000));
            await store.removePolygon(c, 'PIA1', await next(store, 2500));
            await store.putPhrase(phrase('venus'), await next(store, 2000));
            await store.putPhrase(phrase('mars'), await next(store, 2000));
            await store.putPhrase(phrase('pluto'), await next(store, 1000));
        });

        const polygons = await repo.transaction(ann, async store => (await store.livePolygons('PIA1')).map(p => p.key));
        const phrases = await repo.transaction(ann, async store => (await store.livePhrases()).map(p => p.key));

        expect(polygons).toEqual([b, a]);
        expect(phrases).toEqual(['pluto', 'mars', 'venus']);
    });

    it('FR-015: stores the answer to a change id per account', async () => {
        const changeId = randomUUID();
        await repo.transaction(
            ann,
            async store =>
                await store.writeReceipt({
                    changeId,
                    outcome: 'applied',
                    item: { kind: 'phrase', key: 'mars' },
                    appliedAt: 1000,
                }),
        );

        expect(await repo.transaction(ann, async store => await store.receipt(changeId))).toEqual({
            changeId,
            outcome: 'applied',
            item: { kind: 'phrase', key: 'mars' },
            appliedAt: 1000,
        });
        expect(await repo.transaction(bob, async store => await store.receipt(changeId))).toBeNull();
    });

    it('FR-015: a failure inside a push leaves nothing of it behind', async () => {
        const failing = repo.transaction(ann, async store => {
            await store.putPhrase(phrase('mars'), await next(store, 1000));
            throw new Error('boom');
        });

        await expect(failing).rejects.toThrow('boom');
        expect(await repo.transaction(ann, async store => [await store.phrase('mars'), await store.lastSeq()])).toEqual(
            [null, 0],
        );
    });

    it('FR-025: the receipt sweep deletes old receipts of every account and nothing else', async () => {
        for (const [account, appliedAt] of [
            [ann, 1000],
            [bob, 1000],
            [ann, 5000],
        ] as const) {
            await repo.transaction(account, async store => {
                await store.putPhrase(phrase('mars'), await next(store, appliedAt));
                await store.writeReceipt({ changeId: randomUUID(), outcome: 'applied', item: null, appliedAt });
            });
        }

        expect(await repo.deleteReceiptsBefore(5000)).toBe(2);
        expect(await db.select().from(syncReceipts).all()).toHaveLength(1);
        expect(await db.select().from(syncPhrases).all()).toHaveLength(2);
    });

    it('FR-023, SC-009: deleting the account deletes every sync row it owns, and only those', async () => {
        await repo.transaction(ann, async store => {
            await store.setHistoryCleared({ at: 500, seq: await store.nextSeq() });
            await store.putPhrase(phrase('mars'), await next(store, 1000));
            await store.putImage({ id: 'PIA1', frameWidth: 800, frameHeight: 600 }, await next(store, 1000));
            await store.putPolygon(polygon(randomUUID(), 'PIA1'), await next(store, 1000));
            await store.writeReceipt({ changeId: randomUUID(), outcome: 'applied', item: null, appliedAt: 1000 });
        });
        await repo.transaction(bob, async store => await store.putPhrase(phrase('mars'), await next(store, 1000)));

        await accounts.delete(ann);

        for (const table of [syncAccounts, syncPhrases, syncImages, syncPolygons, syncReceipts]) {
            const rows = await db.select({ accountId: table.accountId }).from(table).all();
            const owners = rows.map(row => row.accountId);
            expect(owners).not.toContain(ann);
        }
        expect(await repo.transaction(bob, async store => await store.phrase('mars'))).not.toBeNull();
    });
});
