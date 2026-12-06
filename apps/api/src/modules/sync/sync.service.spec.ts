import { randomUUID } from 'node:crypto';

import type { PullResult, PushResult, SyncRecord, WireChange } from '@nasa-search/contracts';
import { Logger } from '@nestjs/common';

import { rejectionOf } from '../../../test/support/auth-kit.js';
import { FakeClock } from '../../../test/support/fake-clock.js';
import {
    historyClear,
    imageClear,
    imagePut,
    imageRecord,
    phrasePut,
    phraseRecord,
    phraseRemove,
    polygonPut,
    polygonRecord,
    polygonRemove,
    pushOf,
} from '../../../test/support/sync-changes.js';
import { AppException } from '../../common/errors/app.exception.js';
import { type AppDatabase, openDatabase } from '../../database/database.js';
import { AccountRepository } from '../auth/account.repository.js';

import { SyncPushLimiter } from './sync-push-limiter.js';
import { DEFAULT_SYNC_DATA_VERSIONS, MAX_ANNOTATED_IMAGES, type SyncDataVersions } from './sync.constants.js';
import { SyncRepository } from './sync.repository.js';
import { SyncService } from './sync.service.js';
import { syncPhrases, syncReceipts } from './sync.tables.js';

const SECOND = 1000;
const HOUR = 3600 * SECOND;

describe('SyncService', () => {
    let db: AppDatabase;
    let clock: FakeClock;
    let repo: SyncRepository;
    let service: SyncService;
    let ann: string;

    async function newAccount(): Promise<string> {
        const id = randomUUID();
        await new AccountRepository(db).create({
            id,
            email: `${id}@example.com`,
            passwordHash: 'scrypt$x',
            createdAt: new Date(0),
        });
        return id;
    }

    function serviceWith(versions: SyncDataVersions, pushesPerMinute = 60): SyncService {
        return new SyncService(repo, clock, versions, new SyncPushLimiter(clock, pushesPerMinute));
    }

    function now(): number {
        return clock.now().getTime();
    }

    /** One push of `changes`, sent now on a clock `skew` ms off the server's. */
    function push(changes: readonly WireChange[], skew = 0, account = ann): Promise<PushResult> {
        return service.push(account, pushOf(now() + skew, changes));
    }

    function recordOf(result: PushResult, index = 0): SyncRecord | undefined {
        const answer = result.results[index];
        return answer && 'record' in answer ? answer.record : undefined;
    }

    async function everything(account = ann): Promise<SyncRecord[]> {
        return repo.transaction(account, async store => await store.recordsAfter(0, 10_000));
    }

    async function errorOf(promise: Promise<unknown>): Promise<AppException> {
        const error = await rejectionOf(promise);
        if (!(error instanceof AppException)) throw error;
        return error;
    }

    beforeEach(async () => {
        db = await openDatabase(':memory:');
        clock = new FakeClock();
        repo = new SyncRepository(db);
        service = serviceWith(DEFAULT_SYNC_DATA_VERSIONS);
        ann = await newAccount();
    });

    describe('rate limit (security review of the API half, 2026-12-04)', () => {
        it('an account pushing faster than the limit is refused with 429, a stable code and when to retry; nothing lands', async () => {
            service = serviceWith(DEFAULT_SYNC_DATA_VERSIONS, 2);
            await push([phrasePut({ madeAt: now() }, phraseRecord('moon'))]);
            await push([phrasePut({ madeAt: now() }, phraseRecord('mars'))]);

            const refused = await errorOf(push([phrasePut({ madeAt: now() }, phraseRecord('venus'))]));

            expect(refused.getStatus()).toBe(429);
            expect(refused.code).toBe('sync.too-many-pushes');
            expect(refused.details).toEqual({ retryAfterSeconds: 60 });
            expect(refused.headers).toEqual({ 'Retry-After': '60' });
            expect((await everything()).map(record => record.key)).toEqual(['moon', 'mars']);
        });

        it('FR-004: one account at its limit leaves the others alone, and pulls are not limited', async () => {
            service = serviceWith(DEFAULT_SYNC_DATA_VERSIONS, 1);
            const bob = await newAccount();
            await push([historyClear({ madeAt: now() })]);
            await expect(push([historyClear({ madeAt: now() })], 0, bob)).resolves.toBeDefined();
            await expect(service.pull(ann, { since: 0, limit: 10, dataVersion: 1 })).resolves.toBeDefined();
        });
    });

    describe('push', () => {
        it('FR-003, FR-014: stores a phrase whole, with its times moved onto the server’s clock', async () => {
            const skew = HOUR; // the device is an hour fast
            const deviceNow = now() + skew;
            const change = phrasePut(
                { madeAt: deviceNow - SECOND },
                phraseRecord('moon landing', { firstUsedAt: deviceNow - 5 * SECOND, lastUsedAt: deviceNow - SECOND }),
            );

            const result = await push([change], skew);

            expect(result.results).toEqual([
                {
                    id: change.id,
                    outcome: 'applied',
                    record: {
                        seq: 1,
                        kind: 'phrase',
                        key: 'moon landing',
                        removed: false,
                        phrase: phraseRecord('moon landing', {
                            firstUsedAt: now() - 5 * SECOND,
                            lastUsedAt: now() - SECOND,
                        }),
                    },
                },
            ]);
            expect(result).toMatchObject({
                trimmed: [],
                quota: { annotatedImages: 0, limit: MAX_ANNOTATED_IMAGES },
                serverTime: now(),
                dataVersion: 1,
            });
        });

        it('FR-003: a polygon brings its image first, and its changedAt becomes its effective time', async () => {
            const polygon = polygonRecord(randomUUID(), 'PIA1', { createdAt: now() - 9 * SECOND });

            const result = await push([
                polygonPut({ madeAt: now() - 2 * SECOND }, polygon, imageRecord('PIA1', { title: 'Gale' })),
            ]);

            expect(recordOf(result)).toEqual({
                seq: 2,
                kind: 'polygon',
                key: polygon.id,
                removed: false,
                polygon: { ...polygon, changedAt: now() - 2 * SECOND },
            });
            expect((await everything()).map(record => [record.seq, record.kind])).toEqual([
                [1, 'image'],
                [2, 'polygon'],
            ]);
            expect(result.quota.annotatedImages).toBe(1);
        });

        it('FR-003: a frame or title change of an image is its own change; an older one loses', async () => {
            await push([polygonPut({ madeAt: now() - 5 * SECOND }, polygonRecord(randomUUID(), 'PIA1'))]);

            const newer = await push([
                imagePut({ madeAt: now() - SECOND }, imageRecord('PIA1', { frameWidth: 400, title: 'Gale' })),
            ]);
            const older = await push([imagePut({ madeAt: now() - 3 * SECOND }, imageRecord('PIA1'))]);

            expect(newer.results[0]?.outcome).toBe('applied');
            expect(older.results[0]?.outcome).toBe('superseded');
            expect(recordOf(older)).toMatchObject({ kind: 'image', image: { frameWidth: 400, title: 'Gale' } });
        });

        it('FR-011: the later change to a phrase wins whole, whichever arrives first', async () => {
            const later = phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars', { useCount: 5 }));
            const earlier = phrasePut({ madeAt: now() - 3 * SECOND }, phraseRecord('mars', { useCount: 2 }));

            await push([later]);
            const result = await push([earlier]);

            expect(result.results[0]).toMatchObject({ id: earlier.id, outcome: 'superseded' });
            expect(recordOf(result)).toMatchObject({ seq: 1, phrase: { useCount: 5 } });
        });

        it('FR-011 (User Story 5, 2): changes to two polygons of one image are both kept', async () => {
            const [a, b] = [polygonRecord(randomUUID(), 'PIA1'), polygonRecord(randomUUID(), 'PIA1')];
            await push([polygonPut({ madeAt: now() - 5 * SECOND }, a), polygonPut({ madeAt: now() - 5 * SECOND }, b)]);

            const result = await push([
                polygonPut({ madeAt: now() - 2 * SECOND }, { ...a, rotation: 30 }),
                polygonPut({ madeAt: now() - 3 * SECOND }, { ...b, rotation: 60 }),
            ]);

            expect(result.results.map(answer => answer.outcome)).toEqual(['applied', 'applied']);
            expect(result.quota.annotatedImages).toBe(1);
        });

        it('FR-012 (User Story 5, 3): a polygon deleted on one device stays deleted when an earlier move arrives', async () => {
            const polygon = polygonRecord(randomUUID(), 'PIA1');
            await push([polygonPut({ madeAt: now() - 10 * SECOND }, polygon)]);
            await push([polygonRemove({ madeAt: now() - 2 * SECOND, baseCursor: 2 }, polygon.id, 'PIA1')]);

            const result = await push([
                polygonPut({ madeAt: now() - 5 * SECOND, baseCursor: 2 }, { ...polygon, rotation: 45 }),
            ]);

            expect(result.results[0]?.outcome).toBe('superseded');
            expect(recordOf(result)).toEqual({
                seq: 3,
                kind: 'polygon',
                key: polygon.id,
                removed: true,
                imageId: 'PIA1',
            });
            expect(result.quota.annotatedImages).toBe(0);
        });

        it('FR-012: a removal that arrives before the item ever did still beats an older put', async () => {
            await push([phraseRemove({ madeAt: now() - 2 * SECOND }, 'mars')]);

            const result = await push([phrasePut({ madeAt: now() - 5 * SECOND }, phraseRecord('mars'))]);

            expect(result.results[0]?.outcome).toBe('superseded');
            expect(recordOf(result)).toEqual({ seq: 1, kind: 'phrase', key: 'mars', removed: true });
        });

        it('FR-012 (Edge Cases): a phrase used after it was removed elsewhere comes back', async () => {
            await push([phrasePut({ madeAt: now() - 10 * SECOND }, phraseRecord('mars'))]);
            await push([phraseRemove({ madeAt: now() - 5 * SECOND }, 'mars')]);

            const result = await push([
                phrasePut({ madeAt: now() - 2 * SECOND }, phraseRecord('mars', { useCount: 2 })),
            ]);

            expect(result.results[0]?.outcome).toBe('applied');
            expect(recordOf(result)).toMatchObject({ seq: 3, removed: false, phrase: { useCount: 2 } });
        });

        it('FR-012 (Edge Cases): a cleared history keeps the phrases remembered after the clear, and only those', async () => {
            await push([phrasePut({ madeAt: now() - 10 * SECOND }, phraseRecord('mars'))]);
            const clear = historyClear({ madeAt: now() - 5 * SECOND, baseCursor: 1 });

            const cleared = await push([clear]);
            const unseenOlder = await push([phrasePut({ madeAt: now() - 7 * SECOND }, phraseRecord('venus'))]);
            const newer = await push([phrasePut({ madeAt: now() - 2 * SECOND }, phraseRecord('pluto'))]);

            expect(cleared.results).toEqual([{ id: clear.id, outcome: 'applied' }]);
            expect(unseenOlder.results[0]?.outcome).toBe('superseded');
            expect(recordOf(unseenOlder)).toMatchObject({ kind: 'phrase', key: 'venus', removed: true });
            expect(newer.results[0]?.outcome).toBe('applied');
            const live = (await everything()).filter(record => record.kind === 'phrase' && !record.removed);
            expect(live.map(record => record.key)).toEqual(['pluto']);
        });

        it('SC-004 (convergence run): a put older than a clear, arriving after a newer use, leaves the newer use', async () => {
            await push([phrasePut({ madeAt: now() - 10 * SECOND }, phraseRecord('mars'))]);
            await push([historyClear({ madeAt: now() - 6 * SECOND })]);
            await push([phrasePut({ madeAt: now() - 2 * SECOND }, phraseRecord('mars', { useCount: 7 }))]);

            const late = await push([phrasePut({ madeAt: now() - 8 * SECOND }, phraseRecord('mars', { useCount: 2 }))]);

            expect(late.results[0]?.outcome).toBe('superseded');
            expect(recordOf(late)).toMatchObject({ removed: false, phrase: { useCount: 7 } });
            expect(await repo.transaction(ann, async store => await store.phrase('mars'))).toMatchObject({
                removed: false,
            });
        });

        it('SC-004 (convergence run): a polygon put older than "remove all", arriving after a newer put, leaves the newer put', async () => {
            const polygon = polygonRecord(randomUUID(), 'PIA1');
            await push([polygonPut({ madeAt: now() - 10 * SECOND }, polygon)]);
            await push([imageClear({ madeAt: now() - 6 * SECOND }, 'PIA1')]);
            await push([polygonPut({ madeAt: now() - 2 * SECOND }, { ...polygon, rotation: 90 })]);

            const late = await push([polygonPut({ madeAt: now() - 8 * SECOND }, { ...polygon, rotation: 10 })]);

            expect(late.results[0]?.outcome).toBe('superseded');
            expect(recordOf(late)).toMatchObject({ removed: false, polygon: { rotation: 90 } });
            expect(late.quota.annotatedImages).toBe(1);
        });

        it('FR-012: an older clear changes nothing and is answered superseded', async () => {
            await push([historyClear({ madeAt: now() - 2 * SECOND })]);
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars'))]);

            const result = await push([historyClear({ madeAt: now() - 5 * SECOND })]);

            expect(result.results[0]).toMatchObject({ outcome: 'superseded' });
            expect(result.results[0]).not.toHaveProperty('record');
            expect((await everything()).filter(record => record.kind === 'phrase' && !record.removed)).toHaveLength(1);
        });

        it('FR-012: "remove all polygons" removes the older polygons of the image, each with its own seq', async () => {
            const [a, b] = [polygonRecord(randomUUID(), 'PIA1'), polygonRecord(randomUUID(), 'PIA1')];
            await push([polygonPut({ madeAt: now() - 9 * SECOND }, a), polygonPut({ madeAt: now() - 9 * SECOND }, b)]);

            const result = await push([imageClear({ madeAt: now() - SECOND, baseCursor: 3 }, 'PIA1')]);

            expect(result.results[0]).toMatchObject({ outcome: 'applied' });
            expect(result.quota.annotatedImages).toBe(0);
            const tombstones = (await everything()).filter(record => record.kind === 'polygon');
            expect(tombstones.map(record => [record.seq, 'removed' in record && record.removed])).toEqual([
                [4, true],
                [5, true],
            ]);
        });

        it('FR-012: "remove all polygons" of an image the account has not seen still beats its older polygons', async () => {
            const polygon = polygonRecord(randomUUID(), 'PIA7');
            await push([imageClear({ madeAt: now() - 3 * SECOND }, 'PIA7')]);

            const older = await push([polygonPut({ madeAt: now() - 5 * SECOND }, polygon)]);
            const newer = await push([
                polygonPut({ madeAt: now() - SECOND }, polygonRecord(randomUUID(), 'PIA7'), imageRecord('PIA7')),
            ]);

            expect(older.results[0]?.outcome).toBe('superseded');
            expect(recordOf(older)).toMatchObject({ key: polygon.id, removed: true, imageId: 'PIA7' });
            expect(newer.results[0]?.outcome).toBe('applied');
            expect((await everything()).filter(record => record.kind === 'image')).toHaveLength(1);
        });

        it('FR-014: a change made after its author pulled a version sorts after that version, whatever its clock says', async () => {
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars', { useCount: 1 }))]);
            const behind = { madeAt: now() - 3 * SECOND }; // the device's clock was corrected while offline

            const saw = await push([phrasePut({ ...behind, baseCursor: 1 }, phraseRecord('mars', { useCount: 2 }))]);
            const blind = await push([phrasePut(behind, phraseRecord('mars', { useCount: 3 }))]);

            expect(saw.results[0]?.outcome).toBe('applied');
            expect(blind.results[0]?.outcome).toBe('superseded');
            expect(recordOf(blind)).toMatchObject({ phrase: { useCount: 2 } });
        });

        it('FR-015, FR-019: a repeated change id is answered from its receipt and applied once', async () => {
            const change = phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars'));
            const first = await push([change]);
            clock.advance(SECOND);

            const again = await push([change]);

            expect(again.results).toEqual(first.results);
            expect(await repo.transaction(ann, async store => await store.lastSeq())).toBe(1);
        });

        it('FR-015: a repeat after the item changed answers the stored outcome with the item’s current record', async () => {
            const change = phrasePut({ madeAt: now() - 5 * SECOND }, phraseRecord('mars'));
            await push([change]);
            await push([phraseRemove({ madeAt: now() - SECOND }, 'mars')]);

            const again = await push([change]);

            expect(again.results[0]).toEqual({
                id: change.id,
                outcome: 'applied',
                record: { seq: 2, kind: 'phrase', key: 'mars', removed: true },
            });
        });

        it('FR-026: a polygon that claims another image fails the whole push, which leaves nothing behind', async () => {
            const polygon = polygonRecord(randomUUID(), 'PIA1');
            await push([polygonPut({ madeAt: now() - 5 * SECOND }, polygon)]);

            const error = await errorOf(
                push([
                    phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars')),
                    polygonPut({ madeAt: now() - SECOND }, { ...polygon, imageId: 'PIA2' }),
                ]),
            );

            expect(error.getStatus()).toBe(422);
            expect(error.code).toBe('sync.polygon-image-changed');
            expect(error.details).toEqual([
                { path: 'changes.1.polygon.imageId', message: 'The polygon belongs to another image in this account.' },
            ]);
            expect(
                await repo.transaction(ann, async store => [await store.phrase('mars'), await store.lastSeq()]),
            ).toEqual([null, 2]);
        });

        it('FR-026: refuses a data version newer than the server’s, and one older than it answers', async () => {
            service = serviceWith({ current: 2, oldest: 2 });

            const older = await errorOf(service.push(ann, pushOf(now(), [historyClear({ madeAt: now() })], 1)));
            const newer = await errorOf(service.push(ann, pushOf(now(), [historyClear({ madeAt: now() })], 3)));

            expect([older.getStatus(), older.code, older.details]).toEqual([
                409,
                'sync.client-outdated',
                { serverVersion: 2 },
            ]);
            expect([newer.getStatus(), newer.code]).toEqual([409, 'sync.server-outdated']);
            expect(await repo.transaction(ann, async store => await store.lastSeq())).toBe(0);
        });

        describe('FR-027: at most 500 annotated images', () => {
            /** Polygons on images PIA0 … PIA(n−1), one each, in pushes of 100. */
            async function annotate(n: number): Promise<string[]> {
                const polygonIds: string[] = [];
                for (let start = 0; start < n; start += 100) {
                    const changes = Array.from({ length: Math.min(100, n - start) }, (_, i) => {
                        const polygon = polygonRecord(randomUUID(), `PIA${start + i}`);
                        polygonIds.push(polygon.id);
                        return polygonPut({ madeAt: now() - 10 * SECOND }, polygon);
                    });
                    await push(changes);
                }
                return polygonIds;
            }

            it('a polygon on a 501st image is over the quota: nothing written, no receipt, sent again later', async () => {
                const [firstPolygon] = await annotate(MAX_ANNOTATED_IMAGES);
                const extra = polygonPut({ madeAt: now() - SECOND }, polygonRecord(randomUUID(), 'PIA-extra'));

                const refused = await push([
                    extra,
                    polygonPut({ madeAt: now() - SECOND }, polygonRecord(randomUUID(), 'PIA0')),
                ]);

                expect(refused.results.map(answer => answer.outcome)).toEqual(['over-quota', 'applied']);
                expect(refused.results[0]).toEqual({ id: extra.id, outcome: 'over-quota' });
                expect(refused.quota).toEqual({ annotatedImages: 500, limit: 500 });
                expect(
                    await repo.transaction(ann, async store => [
                        await store.image('PIA-extra'),
                        await store.receipt(extra.id),
                    ]),
                ).toEqual([null, null]);

                await push([polygonRemove({ madeAt: now() - SECOND }, firstPolygon ?? '', 'PIA0')]);
                const stillFull = await push([phraseRemove({ madeAt: now() - SECOND }, 'unused')]);
                const removedAll = await push([imageClear({ madeAt: now() - SECOND }, 'PIA0')]);
                const resent = await push([extra]);

                expect(stillFull.quota.annotatedImages).toBe(500); // PIA0 still holds the polygon added above
                expect(removedAll.quota.annotatedImages).toBe(499);
                expect(resent.results[0]?.outcome).toBe('applied');
                expect(resent.quota).toEqual({ annotatedImages: 500, limit: 500 });
            });
        });

        it('FR-006: past 100 phrases the account keeps the 100 most recently changed', async () => {
            const phrases = Array.from({ length: 101 }, (_, i) => `phrase ${String(i).padStart(3, '0')}`);
            await push(
                phrases.slice(0, 100).map((p, i) => phrasePut({ madeAt: now() - 200 * SECOND + i }, phraseRecord(p))),
            );

            const result = await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord(phrases[100] ?? ''))]);

            expect(result.results[0]?.outcome).toBe('applied');
            const live = (await everything()).filter(record => record.kind === 'phrase' && !record.removed);
            expect(live).toHaveLength(100);
            expect(live.map(record => record.key)).not.toContain('phrase 000');
            expect(await repo.transaction(ann, async store => await store.phrase('phrase 000'))).toMatchObject({
                removed: true,
            });
        });

        it('FR-006 («Open questions» 2): past 20 polygons an image keeps its 20 most recently changed and the push names it', async () => {
            const image = imageRecord('PIA1', { title: 'Gale crater' });
            const polygons = Array.from({ length: 20 }, () => polygonRecord(randomUUID(), 'PIA1'));
            await push(polygons.map((p, i) => polygonPut({ madeAt: now() - 100 * SECOND + i }, p, image)));
            const extra = polygonRecord(randomUUID(), 'PIA1');

            const result = await push([polygonPut({ madeAt: now() - SECOND }, extra, image)]);

            expect(result.results[0]?.outcome).toBe('applied');
            expect(result.trimmed).toEqual([{ imageId: 'PIA1', title: 'Gale crater' }]);
            const live = (await everything()).filter(record => record.kind === 'polygon' && !record.removed);
            expect(live).toHaveLength(20);
            expect(live.map(record => record.key)).not.toContain(polygons[0]?.id);
            expect(await repo.transaction(ann, async store => await store.image('PIA1'))).toMatchObject({
                livePolygons: 20,
            });
        });

        it('FR-004: one account’s push never touches another account’s copy', async () => {
            const bob = await newAccount();
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars', { useCount: 9 }))], 0, bob);

            const result = await push([phrasePut({ madeAt: now() - 5 * SECOND }, phraseRecord('mars'))]);

            expect(result.results[0]?.outcome).toBe('applied');
            expect(await everything(bob)).toEqual([
                expect.objectContaining({ seq: 1, phrase: expect.objectContaining({ useCount: 9 }) }),
            ]);
        });
    });

    describe('effective time ceiling (review of the API half, ADR-0009)', () => {
        it('FR-014: chained changes of one item in one push never land after the push arrived, whatever cursor they claim', async () => {
            const changes = Array.from({ length: 100 }, (_, i) =>
                phrasePut({ madeAt: now(), baseCursor: 1_000_000 }, phraseRecord('moon', { useCount: i + 1 })),
            );

            const result = await push(changes);

            expect(result.results.every(answer => answer.outcome === 'applied')).toBe(true);
            const stored = await db.select().from(syncPhrases).all();
            expect(stored.map(row => row.effectiveAt)).toEqual([now()]);
            expect(stored[0]?.useCount).toBe(100);
        });

        it('FR-011: a version written earlier in the same push sets no floor for the next change of that item', async () => {
            const early = phrasePut(
                { madeAt: now() - 2 * SECOND, baseCursor: 5 },
                phraseRecord('moon', { useCount: 1 }),
            );
            const earlier = phrasePut(
                { madeAt: now() - 3 * SECOND, baseCursor: 5 },
                phraseRecord('moon', { useCount: 2 }),
            );

            const result = await push([early, earlier]);

            expect(result.results.map(answer => answer.outcome)).toEqual(['applied', 'superseded']);
            expect((await db.select().from(syncPhrases).all())[0]?.useCount).toBe(1);
        });
    });

    describe('pull', () => {
        function pull(since: number, limit = 500, dataVersion = 1, account = ann): Promise<PullResult> {
            return service.pull(account, { since, limit, dataVersion });
        }

        it('FR-003, FR-009: returns every record after the cursor, live or removed, in seq order', async () => {
            const polygon = polygonRecord(randomUUID(), 'PIA1');
            await push([
                phrasePut({ madeAt: now() - 9 * SECOND }, phraseRecord('mars')),
                polygonPut({ madeAt: now() - 9 * SECOND }, polygon),
                phraseRemove({ madeAt: now() - SECOND }, 'mars'),
            ]);

            const page = await pull(0);

            expect(page).toEqual({
                records: [
                    { seq: 2, kind: 'image', key: 'PIA1', image: imageRecord('PIA1') },
                    {
                        seq: 3,
                        kind: 'polygon',
                        key: polygon.id,
                        removed: false,
                        polygon: { ...polygon, changedAt: now() - 9 * SECOND },
                    },
                    { seq: 4, kind: 'phrase', key: 'mars', removed: true },
                ],
                cursor: 4,
                hasMore: false,
                quota: { annotatedImages: 1, limit: MAX_ANNOTATED_IMAGES },
                serverTime: now(),
                dataVersion: 1,
            });
        });

        it('FR-009: pages by seq — a full page says more follow and its cursor is its last record', async () => {
            await push(['a', 'b', 'c'].map(p => phrasePut({ madeAt: now() - SECOND }, phraseRecord(`mars ${p}`))));

            const first = await pull(0, 2);
            const second = await pull(first.cursor, 2);

            expect([first.records.map(r => r.seq), first.cursor, first.hasMore]).toEqual([[1, 2], 2, true]);
            expect([second.records.map(r => r.seq), second.cursor, second.hasMore]).toEqual([[3], 3, false]);
        });

        it('FR-009, FR-014: the last page’s cursor is the account’s latest seq, a clear without records included', async () => {
            await push([phrasePut({ madeAt: now() - 9 * SECOND }, phraseRecord('mars'))]);
            await push([imageClear({ madeAt: now() - SECOND }, 'PIA9')]); // seq 2, a marker only

            const page = await pull(1);

            expect(page).toMatchObject({ records: [], cursor: 2, hasMore: false });
        });

        it('FR-009: an account that never synced has an empty copy at cursor 0', async () => {
            expect(await pull(0)).toMatchObject({
                records: [],
                cursor: 0,
                hasMore: false,
                quota: { annotatedImages: 0 },
            });
        });

        it('FR-009: a cursor beyond the account’s latest seq is refused, so the device pulls everything again', async () => {
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars'))]);

            const ahead = await errorOf(pull(2));
            const never = await errorOf(pull(1, 500, 1, await newAccount()));

            expect([ahead.getStatus(), ahead.code]).toEqual([409, 'sync.cursor-ahead']);
            expect(never.code).toBe('sync.cursor-ahead');
        });

        it('FR-026: refuses a data version newer than the server’s, and one older than it answers', async () => {
            service = serviceWith({ current: 2, oldest: 2 });

            const older = await errorOf(pull(0, 500, 1));
            const newer = await errorOf(pull(0, 500, 3));

            expect([older.code, older.details]).toEqual(['sync.client-outdated', { serverVersion: 2 }]);
            expect(newer.code).toBe('sync.server-outdated');
        });

        it('FR-004: returns only the signed-in account’s records', async () => {
            const bob = await newAccount();
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars'))], 0, bob);

            expect((await pull(0)).records).toEqual([]);
            expect((await pull(0, 500, 1, bob)).records).toHaveLength(1);
        });
    });

    describe('receipt sweep', () => {
        const DAY = 24 * HOUR;

        it('FR-015: deletes the receipts older than 90 days, of every account, and nothing else (FR-025)', async () => {
            const bob = await newAccount();
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars'))]);
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars'))], 0, bob);
            clock.advance(60 * DAY);
            await push([phrasePut({ madeAt: now() - SECOND }, phraseRecord('venus'))]);
            clock.advance(30 * DAY + SECOND);

            const swept = await service.sweepReceipts();

            expect(swept).toBe(2);
            expect(await db.select().from(syncReceipts).all()).toHaveLength(1);
            expect((await everything()).map(record => record.key)).toEqual(['mars', 'venus']);
            expect(await everything(bob)).toHaveLength(1);
        });

        it('FR-015 (ADR-0009): a change repeated after its receipt was swept still leaves the same item', async () => {
            const change = phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars', { useCount: 4 }));
            const first = await push([change]);
            clock.advance(91 * DAY);
            await service.sweepReceipts();

            const again = await push([change]);

            expect(again.results[0]?.outcome).toBe('applied');
            expect(recordOf(again)).toEqual({ ...recordOf(first), seq: 2 });
            expect((await everything()).filter(record => record.kind === 'phrase')).toHaveLength(1);
        });

        it('says it ran even when nothing was old enough — a heartbeat at debug level', async () => {
            const heartbeat = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
            try {
                expect(await service.sweepReceipts()).toBe(0);
                expect(heartbeat).toHaveBeenCalledWith('Receipt sweep: nothing older than 90 days');
            } finally {
                vi.restoreAllMocks();
            }
        });

        it('runs every hour; a failing sweep is logged and the timer keeps running', async () => {
            vi.useFakeTimers();
            const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
            const sweep = vi.spyOn(service, 'sweepReceipts').mockRejectedValue(new RangeError('boom'));
            try {
                service.onModuleInit();

                await vi.advanceTimersByTimeAsync(2 * HOUR);

                expect(sweep).toHaveBeenCalledTimes(2);
                expect(logged).toHaveBeenCalledTimes(2);
                // Review of the API half: the message and the stack, not the class alone.
                expect(logged).toHaveBeenCalledWith(
                    'Receipt sweep failed: RangeError: boom',
                    expect.stringContaining('at '),
                );
            } finally {
                service.onModuleDestroy();
                vi.useRealTimers();
                vi.restoreAllMocks();
            }
        });
    });

    it('FR-026: a refused data version is logged with the account, never with the data', async () => {
        const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        try {
            await errorOf(service.push(ann, pushOf(now(), [historyClear({ madeAt: now() })], 2)));
            await errorOf(serviceWith({ current: 3, oldest: 3 }).pull(ann, { since: 0, limit: 10, dataVersion: 1 }));
            expect(warned.mock.calls.map(call => String(call[0]))).toEqual([
                expect.stringContaining(`account ${ann}`),
                expect.stringContaining(`account ${ann}`),
            ]);
        } finally {
            vi.restoreAllMocks();
        }
    });
});
