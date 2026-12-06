import { randomUUID } from 'node:crypto';

import {
    MAX_CLOCK_AHEAD_MS,
    pullPageSchema,
    pullResultSchema,
    pushResultSchema,
    readPullRecords,
    type WireChange,
} from '@nasa-search/contracts';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';

import { type AppDatabase, DATABASE } from '../src/database/database.js';
import { syncAccounts, syncImages, syncPhrases, syncPolygons, syncReceipts } from '../src/modules/sync/sync.tables.js';

import { clientOf, newEmail, PASSWORD, sessionCookie } from './support/http.js';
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
} from './support/sync-changes.js';
import { createTestApp, type TestApp } from './support/test-app.js';

const SECOND = 1000;
const CHANGES = '/api/v1/sync/changes';

/** The `path` of every issue in a 422's `details`. */
function issuePaths(res: request.Response): string[] {
    const details: unknown = res.body?.error?.details;
    if (!Array.isArray(details)) return [];
    return details.map((issue: unknown) =>
        typeof issue === 'object' && issue !== null && 'path' in issue ? String(issue.path) : '?',
    );
}

interface Account {
    readonly id: string;
    readonly email: string;
    readonly cookie: string;
}

describe('Sync (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp();
    });
    afterAll(() => t.close());

    function server(): ReturnType<TestApp['app']['getHttpServer']> {
        return t.app.getHttpServer();
    }

    function now(): number {
        return t.clock.now().getTime();
    }

    async function signedIn(): Promise<Account> {
        const email = newEmail();
        const res = await clientOf(t.app).signUp(email).expect(201);
        return { id: String(res.body.data.id), email, cookie: sessionCookie(res) };
    }

    function push(cookie: string | undefined, body: object): request.Test {
        const req = request(server()).post(CHANGES);
        return cookie === undefined ? req.send(body) : req.set('Cookie', cookie).send(body);
    }

    function pushChanges(account: Account, changes: readonly WireChange[], dataVersion = 1): request.Test {
        return push(account.cookie, pushOf(now(), changes, dataVersion));
    }

    function pull(cookie: string | undefined, query: Record<string, string | number>): request.Test {
        const req = request(server()).get(CHANGES).query(query);
        return cookie === undefined ? req : req.set('Cookie', cookie);
    }

    describe('POST /api/v1/sync/changes — push', () => {
        it('FR-003, FR-008: applies every kind of change and answers in the strict wire shape', async () => {
            const account = await signedIn();
            const [kept, dropped] = [polygonRecord(randomUUID(), 'PIA1'), polygonRecord(randomUUID(), 'PIA1')];
            const changes = [
                phrasePut({ madeAt: now() - 9 * SECOND }, phraseRecord('old phrase')),
                historyClear({ madeAt: now() - 8 * SECOND }),
                phrasePut({ madeAt: now() - 7 * SECOND }, phraseRecord('moon landing', { useCount: 3 })),
                phraseRemove({ madeAt: now() - 7 * SECOND }, 'never seen'),
                polygonPut({ madeAt: now() - 6 * SECOND }, kept, imageRecord('PIA1', { title: 'Gale crater' })),
                polygonPut({ madeAt: now() - 6 * SECOND }, dropped),
                polygonRemove({ madeAt: now() - 5 * SECOND }, dropped.id, 'PIA1'),
                imagePut(
                    { madeAt: now() - 4 * SECOND },
                    imageRecord('PIA1', { frameWidth: 1024, title: 'Gale crater' }),
                ),
                polygonPut({ madeAt: now() - 6 * SECOND }, polygonRecord(randomUUID(), 'PIA2')),
                imageClear({ madeAt: now() - 3 * SECOND }, 'PIA2'),
            ];

            const res = await pushChanges(account, changes);

            expect(res.status).toBe(200);
            expect(Object.keys(res.body)).toEqual(['data']);
            const result = pushResultSchema.parse(res.body.data);
            expect(result.results.map(answer => answer.outcome)).toEqual(Array(changes.length).fill('applied'));
            expect(result).toMatchObject({ trimmed: [], quota: { annotatedImages: 1, limit: 500 }, dataVersion: 1 });

            const page = pullResultSchema.parse((await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data);
            const live = page.records.filter(record => !('removed' in record) || !record.removed);
            expect(live.map(record => [record.kind, record.key])).toEqual([
                ['phrase', 'moon landing'],
                ['polygon', kept.id],
                ['image', 'PIA1'],
                ['image', 'PIA2'],
            ]);
            expect(live.find(record => record.kind === 'image' && record.key === 'PIA1')).toMatchObject({
                image: { frameWidth: 1024, title: 'Gale crater' },
            });
        });

        it('FR-015, FR-019: a batch sent twice is answered from the receipts and applied once', async () => {
            const account = await signedIn();
            const body = pushOf(now(), [
                phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars')),
                polygonPut({ madeAt: now() - SECOND }, polygonRecord(randomUUID(), 'PIA1')),
            ]);

            const first = await push(account.cookie, body).expect(200);
            const again = await push(account.cookie, body).expect(200);

            expect(again.body.data.results).toEqual(first.body.data.results);
            const page = await pull(account.cookie, { since: 0, dataVersion: 1 });
            expect(page.body.data.cursor).toBe(3);
        });

        it('FR-027: with 500 annotated images, a polygon on one more is answered over-quota and the rest applies', async () => {
            const account = await signedIn();
            for (let batch = 0; batch < 5; batch++) {
                const changes = Array.from({ length: 100 }, (_, i) =>
                    polygonPut({ madeAt: now() - SECOND }, polygonRecord(randomUUID(), `PIA${batch * 100 + i}`)),
                );
                await pushChanges(account, changes).expect(200);
            }
            const extra = polygonPut({ madeAt: now() - SECOND }, polygonRecord(randomUUID(), 'PIA-501'));

            const res = await pushChanges(account, [
                extra,
                polygonPut({ madeAt: now() - SECOND }, polygonRecord(randomUUID(), 'PIA0')),
            ]);

            expect(res.status).toBe(200);
            expect(res.body.data.results).toEqual([
                { id: extra.id, outcome: 'over-quota' },
                expect.objectContaining({ outcome: 'applied' }),
            ]);
            expect(res.body.data.quota).toEqual({ annotatedImages: 500, limit: 500 });
        });

        it('FR-026: a body that breaks the shapes is refused with 422 and the path of every problem', async () => {
            const account = await signedIn();
            const id = randomUUID();
            const tooFew = polygonPut({ madeAt: now() }, { ...polygonRecord(randomUUID(), 'PIA1'), vertices: [] });

            const res = await push(account.cookie, {
                ...pushOf(now(), [
                    tooFew,
                    phrasePut({ madeAt: now(), id }, phraseRecord('Not Normalised')),
                    historyClear({ madeAt: now(), id }),
                ]),
            });

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('validation.failed');
            expect(issuePaths(res)).toEqual(
                expect.arrayContaining(['changes.0.polygon.vertices', 'changes.1.phrase.phrase', 'changes.2.id']),
            );
        });

        it('QA 2026-12-04 SPEC-GAP, FR-026 (owner 2026-12-04): values outside the tier 1 rules are a 422 naming each field', async () => {
            const account = await signedIn();
            const image = imageRecord('PIA1', { frameWidth: 853, frameHeight: 480 });
            const changes = [
                phrasePut({ madeAt: now() }, phraseRecord('mars', { firstUsedAt: 3_000, lastUsedAt: 2_000 })),
                polygonPut(
                    { madeAt: now() },
                    {
                        ...polygonRecord(randomUUID(), 'PIA1'),
                        vertices: [
                            { x: 5000, y: 10 },
                            { x: 100, y: 10 },
                            { x: 10, y: 100 },
                        ],
                        rotation: 720,
                        colorIndex: 99_999,
                    },
                    image,
                ),
                imagePut({ madeAt: now() }, imageRecord('a'.repeat(201), { frameWidth: 1.5 })),
                phrasePut({ madeAt: now() }, phraseRecord('venus', { useCount: 1.5 })),
            ];

            const res = await push(account.cookie, pushOf(now(), changes));

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('validation.failed');
            expect(issuePaths(res).sort()).toEqual(
                [
                    'changes.0.phrase.firstUsedAt',
                    'changes.1.polygon.rotation',
                    'changes.1.polygon.colorIndex',
                    'changes.1.polygon.vertices.0.x',
                    'changes.2.image.id',
                    'changes.2.image.frameWidth',
                    'changes.3.phrase.useCount',
                ].sort(),
            );
            expect((await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data.records).toEqual([]);
        });

        it('QA 2026-12-04 SPEC-GAP, FR-026: values at the edges of the tier 1 rules are applied', async () => {
            const account = await signedIn();
            const image = imageRecord('a'.repeat(200), { frameWidth: 1, frameHeight: 1 });
            const margin = Math.SQRT2;
            const changes = [
                phrasePut(
                    { madeAt: now() },
                    phraseRecord('mars', {
                        useCount: 1,
                        openCount: 0,
                        lastMatchCount: 0,
                        firstUsedAt: 2_000,
                        lastUsedAt: 2_000,
                    }),
                ),
                polygonPut(
                    { madeAt: now() },
                    {
                        ...polygonRecord(randomUUID(), image.id),
                        vertices: [
                            { x: -margin, y: -margin },
                            { x: 1 + margin, y: 0 },
                            { x: 0, y: 1 + margin },
                        ],
                        rotation: Math.PI,
                        colorIndex: 5,
                    },
                    image,
                ),
            ];

            const res = await push(account.cookie, pushOf(now(), changes));

            expect(res.status).toBe(200);
            expect(pushResultSchema.parse(res.body.data).results.map(result => result.outcome)).toEqual([
                'applied',
                'applied',
            ]);
        });

        it('QA re-test 2026-12-05 SPEC-GAP, FR-026 (owner 2026-12-05): a time below 0 or with a fraction, or a polygon created after it last changed, is a 422 naming each field', async () => {
            const account = await signedIn();
            const changes = [
                phrasePut({ madeAt: now() }, phraseRecord('mars', { firstUsedAt: -5, lastUsedAt: 2_000.5 })),
                polygonPut(
                    { madeAt: now() },
                    polygonRecord(randomUUID(), 'PIA1', { createdAt: 3_000, changedAt: 2_000 }),
                    imageRecord('PIA1'),
                ),
            ];

            const res = await push(account.cookie, pushOf(now(), changes));

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('validation.failed');
            expect(issuePaths(res).sort()).toEqual([
                'changes.0.phrase.firstUsedAt',
                'changes.0.phrase.lastUsedAt',
                'changes.1.polygon.createdAt',
            ]);
            expect((await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data.records).toEqual([]);
        });

        it("QA 2026-12-05 re-test 2 BUG 2, FR-014, FR-026: a device whose clock is two days fast is applied, its times stored on the server's clock", async () => {
            const account = await signedIn();
            const device = now() + 2 * MAX_CLOCK_AHEAD_MS;
            const polygon = polygonRecord(randomUUID(), 'PIA1', { createdAt: device - SECOND, changedAt: device });
            const changes = [
                phrasePut({ madeAt: device }, phraseRecord('rhea', { firstUsedAt: device, lastUsedAt: device })),
                polygonPut({ madeAt: device }, polygon, imageRecord('PIA1')),
            ];

            const res = await push(account.cookie, pushOf(device, changes));

            expect(res.status).toBe(200);
            expect(pushResultSchema.parse(res.body.data).results.map(result => result.outcome)).toEqual([
                'applied',
                'applied',
            ]);
            const { records } = pullResultSchema.parse(
                (await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data,
            );
            expect(records.find(record => record.kind === 'phrase')).toMatchObject({
                phrase: { firstUsedAt: now(), lastUsedAt: now() },
            });
            expect(records.find(record => record.kind === 'polygon')).toMatchObject({
                polygon: { createdAt: now() - SECOND, changedAt: now() },
            });
        });

        it('QA 2026-12-05 re-test 2 BUG 2, FR-014, FR-026: a device three days slow re-sending a phrase pulled from the account is applied', async () => {
            const account = await signedIn();
            const device = now() - 3 * MAX_CLOCK_AHEAD_MS;
            // Its times are the account's (pulled), not this device's: rebasing cannot place them, so they are kept within the arrival.
            const pulled = phraseRecord('dione', { firstUsedAt: now() - SECOND, lastUsedAt: now() - SECOND });

            const res = await push(account.cookie, pushOf(device, [phrasePut({ madeAt: device }, pulled)]));

            expect(res.status).toBe(200);
            const { records } = pullResultSchema.parse(
                (await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data,
            );
            expect(records).toMatchObject([{ kind: 'phrase', key: 'dione', phrase: { lastUsedAt: now() } }]);
        });

        it("QA 2026-12-05 re-test 2 BUG 2, FR-026: a change whose time rebased onto the server's clock is still more than a day ahead — the clock set back since it was made — is a 422 naming it; nothing of the batch lands", async () => {
            const account = await signedIn();
            // The device's clock now reads two days slow; the last change was made before it was set back.
            const device = now() - 2 * MAX_CLOCK_AHEAD_MS;
            const changes = [
                phrasePut({ madeAt: device }, phraseRecord('mimas')),
                phrasePut({ madeAt: device + MAX_CLOCK_AHEAD_MS }, phraseRecord('venus')),
                historyClear({ madeAt: device + MAX_CLOCK_AHEAD_MS + 1 }),
            ];

            const res = await push(account.cookie, pushOf(device, changes));

            expect(res.status).toBe(422);
            expect(res.body.error.code).toBe('validation.failed');
            expect(issuePaths(res)).toEqual(['changes.2.madeAt']);
            expect((await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data.records).toEqual([]);
        });

        it('QA re-test 2026-12-05 SPEC-GAP, FR-026, ADR-0009: a device whose clock is a day ahead is applied and re-dated; times at 0 are applied; every record reads back', async () => {
            const account = await signedIn();
            const device = now() + MAX_CLOCK_AHEAD_MS;
            const image = imageRecord('PIA1');
            const ahead = polygonRecord(randomUUID(), 'PIA1', { createdAt: device - 10, changedAt: device });
            // Made before it was created on the device's own clock: stored created no later than it changed.
            const early = polygonRecord(randomUUID(), 'PIA1', { createdAt: device, changedAt: device, order: 1 });
            const changes = [
                phrasePut({ madeAt: device }, phraseRecord('mars', { firstUsedAt: 0, lastUsedAt: device })),
                polygonPut({ madeAt: device }, ahead, image),
                polygonPut({ madeAt: device - 60 * SECOND }, early, image),
            ];

            const res = await push(account.cookie, pushOf(device, changes));

            expect(res.status).toBe(200);
            expect(pushResultSchema.parse(res.body.data).results.map(result => result.outcome)).toEqual([
                'applied',
                'applied',
                'applied',
            ]);
            const page = (await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data;
            const { records, skipped } = readPullRecords(pullPageSchema.parse(page).records);
            expect(skipped).toEqual([]);
            const polygons = records.flatMap(record =>
                record.kind === 'polygon' && !record.removed ? [record.polygon] : [],
            );
            expect(polygons).toHaveLength(2);
            for (const polygon of polygons) {
                expect(polygon.createdAt).toBeLessThanOrEqual(polygon.changedAt);
                expect(polygon.changedAt).toBeLessThanOrEqual(now());
            }
            const mars = records.find(record => record.kind === 'phrase' && record.key === 'mars');
            expect(mars).toMatchObject({ phrase: { firstUsedAt: 0, lastUsedAt: now() } });
        });

        it('FR-004, SC-007: a body cannot name an account — an unknown field is a 422', async () => {
            const account = await signedIn();

            const res = await push(account.cookie, {
                ...pushOf(now(), [historyClear({ madeAt: now() })]),
                accountId: 'x',
            });

            expect(res.status).toBe(422);
            expect(res.body.error.details).toEqual([{ path: '', message: expect.stringContaining('accountId') }]);
        });

        it('FR-026: a polygon moved to another image is refused with its own 422 and nothing of the batch lands', async () => {
            const account = await signedIn();
            const polygon = polygonRecord(randomUUID(), 'PIA1');
            await pushChanges(account, [polygonPut({ madeAt: now() - SECOND }, polygon)]).expect(200);

            const res = await pushChanges(account, [
                phrasePut({ madeAt: now() }, phraseRecord('mars')),
                polygonPut({ madeAt: now() }, { ...polygon, imageId: 'PIA2' }),
            ]);

            expect(res.status).toBe(422);
            expect(res.body.error).toEqual({
                code: 'sync.polygon-image-changed',
                message: 'A polygon cannot move to another image.',
                details: [
                    {
                        path: 'changes.1.polygon.imageId',
                        message: 'The polygon belongs to another image in this account.',
                    },
                ],
            });
            expect((await pull(account.cookie, { since: 0, dataVersion: 1 })).body.data.records).toHaveLength(2);
        });

        it('FR-026: a newer data version than the server’s is a 409 to retry later', async () => {
            const account = await signedIn();

            const res = await pushChanges(account, [historyClear({ madeAt: now() })], 2);

            expect(res.status).toBe(409);
            expect(res.body.error.code).toBe('sync.server-outdated');
        });

        it('refuses a body over 512 kB with 413', async () => {
            const account = await signedIn();

            const res = await push(account.cookie, { pad: 'x'.repeat(513 * 1024) });

            expect(res.status).toBe(413);
            expect(res.body.error.code).toBe('http.payload-too-large');
        });
    });

    describe('GET /api/v1/sync/changes — pull', () => {
        it('FR-009: pages through the records by seq, the query read as numbers', async () => {
            const account = await signedIn();
            await pushChanges(
                account,
                ['a', 'b', 'c'].map(p => phrasePut({ madeAt: now() - SECOND }, phraseRecord(`mars ${p}`))),
            ).expect(200);

            const first = await pull(account.cookie, { since: '0', limit: '2', dataVersion: '1' });
            const second = await pull(account.cookie, { since: first.body.data.cursor, limit: 2, dataVersion: 1 });

            expect(first.status).toBe(200);
            const page = pullResultSchema.parse(first.body.data);
            expect(page).toMatchObject({ cursor: 2, hasMore: true });
            expect(page.records.map(record => record.key)).toEqual(['mars a', 'mars b']);
            expect(second.body.data).toMatchObject({ cursor: 3, hasMore: false, records: [{ key: 'mars c' }] });
        });

        it('FR-026 (re-review 2026-12-05): a stored record a device cannot read is skipped by it, the rest of the page read and the cursor moved; the record stays', async () => {
            const account = await signedIn();
            await pushChanges(account, [phrasePut({ madeAt: now() - 2 * SECOND }, phraseRecord('venus'))]).expect(200);
            // A version stored before the 200-character bound, as an older service accepted it.
            const legacyId = 'x'.repeat(250);
            const db = t.app.get<AppDatabase>(DATABASE);
            await db
                .update(syncAccounts)
                .set({ lastSeq: sql`${syncAccounts.lastSeq} + 1` })
                .where(eq(syncAccounts.accountId, account.id))
                .run();
            await db
                .insert(syncImages)
                .values({
                    accountId: account.id,
                    seq: 2,
                    effectiveAt: now() - SECOND,
                    changeId: randomUUID(),
                    imageId: legacyId,
                    frameWidth: 640,
                    frameHeight: 480,
                })
                .run();
            await pushChanges(account, [phrasePut({ madeAt: now() }, phraseRecord('mars'))]).expect(200);

            const res = await pull(account.cookie, { since: 0, dataVersion: 1 }).expect(200);

            // Read whole, the page would stall a device for good; read as the device reads it, one record is left.
            expect(pullResultSchema.safeParse(res.body.data).success).toBe(false);
            const page = pullPageSchema.parse(res.body.data);
            const { records, skipped } = readPullRecords(page.records);
            expect(records.map(record => record.key)).toEqual(['venus', 'mars']);
            expect(skipped).toEqual([{ index: 1, seq: 2, kind: 'image', reason: expect.stringContaining('key') }]);
            expect(page).toMatchObject({ cursor: 3, hasMore: false });
            const kept = await db.select().from(syncImages).where(eq(syncImages.accountId, account.id)).all();
            expect(kept.map(image => image.imageId)).toEqual([legacyId]);
        });

        it('FR-026: a query that breaks its shape is refused with 422 and the path of every problem', async () => {
            const account = await signedIn();

            const res = await pull(account.cookie, { since: '-1', limit: '1001', extra: 'x' });

            expect(res.status).toBe(422);
            expect(issuePaths(res)).toEqual(expect.arrayContaining(['since', 'limit', 'dataVersion', '']));
        });

        it('FR-009: a cursor beyond the account is a 409 — pull everything from 0', async () => {
            const account = await signedIn();

            const res = await pull(account.cookie, { since: 5, dataVersion: 1 });

            expect(res.status).toBe(409);
            expect(res.body.error.code).toBe('sync.cursor-ahead');
            await pull(account.cookie, { since: 0, dataVersion: 1 }).expect(200);
        });

        it('FR-026: a newer data version than the server’s is a 409 to retry later', async () => {
            const account = await signedIn();

            const res = await pull(account.cookie, { since: 0, dataVersion: 2 });

            expect(res.status).toBe(409);
            expect(res.body.error.code).toBe('sync.server-outdated');
        });
    });

    describe('FR-004, FR-017, FR-024: only a live session reaches the copy', () => {
        const routes = [
            ['push', (cookie?: string) => push(cookie, pushOf(Date.now(), [historyClear({ madeAt: Date.now() })]))],
            ['pull', (cookie?: string) => pull(cookie, { since: 0, dataVersion: 1 })],
        ] as const;

        it.each(routes)('%s without a session cookie is 401 auth.not-signed-in', async (_name, call) => {
            const res = await call();

            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('auth.not-signed-in');
        });

        it.each(routes)('%s with a signed-out session is 401 auth.session-expired', async (_name, call) => {
            const account = await signedIn();
            await request(server()).delete('/api/v1/sessions/current').set('Cookie', account.cookie).expect(204);

            const res = await call(account.cookie);

            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('auth.session-expired');
        });

        it.each(routes)('%s for a deleted account is 401 auth.account-deleted', async (_name, call) => {
            const account = await signedIn();
            const other = sessionCookie(await clientOf(t.app).signIn(account.email).expect(201));
            await request(server())
                .delete('/api/v1/accounts/me')
                .set('Cookie', account.cookie)
                .send({ confirmation: 'password', password: PASSWORD })
                .expect(204);

            const res = await call(other);

            expect(res.status).toBe(401);
            expect(res.body.error.code).toBe('auth.account-deleted');
        });
    });

    describe('FR-004, SC-007: two accounts', () => {
        it('the same phrase and the same polygon id in two accounts never touch each other', async () => {
            const [ann, bob] = [await signedIn(), await signedIn()];
            const polygon = polygonRecord(randomUUID(), 'PIA1');
            await pushChanges(ann, [
                phrasePut({ madeAt: now() - 5 * SECOND }, phraseRecord('mars', { useCount: 1 })),
                polygonPut({ madeAt: now() - 5 * SECOND }, polygon),
            ]).expect(200);

            const bobs = await pushChanges(bob, [
                phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars', { useCount: 9 })),
                polygonRemove({ madeAt: now() - SECOND }, polygon.id, 'PIA1'),
            ]);

            const outcomes = pushResultSchema.parse(bobs.body.data).results.map(answer => answer.outcome);
            expect(outcomes).toEqual(['applied', 'applied']);
            const annSees = (await pull(ann.cookie, { since: 0, dataVersion: 1 })).body.data;
            const bobSees = (await pull(bob.cookie, { since: 0, dataVersion: 1 })).body.data;
            expect(annSees.records).toEqual([
                expect.objectContaining({ kind: 'phrase', phrase: expect.objectContaining({ useCount: 1 }) }),
                expect.objectContaining({ kind: 'image', key: 'PIA1' }),
                expect.objectContaining({ kind: 'polygon', key: polygon.id, removed: false }),
            ]);
            expect(annSees.quota.annotatedImages).toBe(1);
            expect(bobSees.records).toEqual([
                expect.objectContaining({ kind: 'phrase', phrase: expect.objectContaining({ useCount: 9 }) }),
                expect.objectContaining({ kind: 'polygon', key: polygon.id, removed: true }),
            ]);
        });
    });

    describe('FR-023, SC-009: deleting the account', () => {
        it('erases every synced row of the account at once, and only that account’s', async () => {
            const [ann, bob] = [await signedIn(), await signedIn()];
            const everything = [
                phrasePut({ madeAt: now() - 5 * SECOND }, phraseRecord('mars')),
                historyClear({ madeAt: now() - 4 * SECOND }),
                polygonPut({ madeAt: now() - 3 * SECOND }, polygonRecord(randomUUID(), 'PIA1')),
                imageClear({ madeAt: now() - 2 * SECOND }, 'PIA9'),
            ];
            await pushChanges(ann, everything).expect(200);
            await pushChanges(bob, [phrasePut({ madeAt: now() - SECOND }, phraseRecord('mars'))]).expect(200);

            await request(server())
                .delete('/api/v1/accounts/me')
                .set('Cookie', ann.cookie)
                .send({ confirmation: 'email', email: ann.email })
                .expect(204);

            const db = t.app.get<AppDatabase>(DATABASE);
            for (const table of [syncAccounts, syncPhrases, syncImages, syncPolygons, syncReceipts]) {
                expect(await db.select().from(table).where(eq(table.accountId, ann.id)).all()).toEqual([]);
            }
            expect(await db.select().from(syncPhrases).where(eq(syncPhrases.accountId, bob.id)).all()).toHaveLength(1);
        });
    });
});

describe('Sync with an older device (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp({ syncVersions: { current: 2, oldest: 2 } });
    });
    afterAll(() => t.close());

    it('FR-026: push and pull from a data version the server no longer answers are 409 with its version', async () => {
        const res = await clientOf(t.app).signUp(newEmail()).expect(201);
        const cookie = sessionCookie(res);
        const now = t.clock.now().getTime();

        const pushed = await request(t.app.getHttpServer())
            .post(CHANGES)
            .set('Cookie', cookie)
            .send(pushOf(now, [historyClear({ madeAt: now })], 1));
        const pulled = await request(t.app.getHttpServer())
            .get(CHANGES)
            .query({ since: 0, dataVersion: 1 })
            .set('Cookie', cookie);

        for (const answer of [pushed, pulled]) {
            expect(answer.status).toBe(409);
            expect(answer.body.error).toEqual({
                code: 'sync.client-outdated',
                message: 'This version of the app is too old to sync. Reload the app.',
                details: { serverVersion: 2 },
            });
        }
    });
});

describe('Sync push rate limit (e2e, security review of the API half, 2026-12-04)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp({ syncPushesPerMinute: 2 });
    });
    afterAll(() => t.close());

    async function cookieOfNewAccount(): Promise<string> {
        return sessionCookie(await clientOf(t.app).signUp(newEmail()).expect(201));
    }

    function pushClear(cookie: string): request.Test {
        const now = t.clock.now().getTime();
        return request(t.app.getHttpServer())
            .post(CHANGES)
            .set('Cookie', cookie)
            .send(pushOf(now, [historyClear({ madeAt: now })]));
    }

    it('an account over its pushes per minute is answered 429 with a stable code and Retry-After; others and pulls go on', async () => {
        const ann = await cookieOfNewAccount();
        const bob = await cookieOfNewAccount();
        await pushClear(ann).expect(200);
        await pushClear(ann).expect(200);

        const refused = await pushClear(ann);

        expect(refused.status).toBe(429);
        expect(refused.headers['retry-after']).toBe('60');
        expect(refused.body).toEqual({
            error: {
                code: 'sync.too-many-pushes',
                message: 'Too many sync requests. Try again in 60 s.',
                details: { retryAfterSeconds: 60 },
            },
        });
        await pushClear(bob).expect(200);
        await request(t.app.getHttpServer())
            .get(CHANGES)
            .query({ since: 0, dataVersion: 1 })
            .set('Cookie', ann)
            .expect(200);

        t.clock.advance(60 * SECOND);
        await pushClear(ann).expect(200);
    });

    it('review 2026-12-05, FR-026: a push refused for a change still more than a day ahead once rebased does not count against the limit', async () => {
        const ann = await cookieOfNewAccount();
        await pushClear(ann).expect(200);
        // A clock set back by more than a day since the change was made (T504).
        const now = t.clock.now().getTime();
        const setBack = await request(t.app.getHttpServer())
            .post(CHANGES)
            .set('Cookie', ann)
            .send(pushOf(now, [historyClear({ madeAt: now + MAX_CLOCK_AHEAD_MS + 1 })]));
        expect(setBack.status).toBe(422);
        expect(setBack.body.error.code).toBe('validation.failed');

        // The limit is 2 a minute: one push counted so far, so this one still goes through.
        await pushClear(ann).expect(200);
        await pushClear(ann).expect(429);
    });
});
