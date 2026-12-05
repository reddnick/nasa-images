import { describe, expect, it } from 'vitest';

import {
    changeSchema,
    MAX_CLOCK_AHEAD_MS,
    MAX_ENTITY_ID_LENGTH,
    MAX_IMAGE_TITLE_LENGTH,
    MAX_POLYGON_VERTICES,
    POLYGON_PALETTE_SIZE,
    phraseRecordSchema,
    PULL_DEFAULT_LIMIT,
    PULL_MAX_LIMIT,
    pullPageSchema,
    pullQuerySchema,
    pullResultSchema,
    PUSH_MAX_CHANGES,
    pushChangesSchema,
    pushResultSchema,
    readPullRecords,
    syncRecordSchema,
    timesAhead,
} from './index.js';

const NOW = 1_764_850_000_000;
let nextId = 0;

/** A fresh, valid UUID per call, so ids are unique unless a test repeats one on purpose. */
function uuid(): string {
    nextId += 1;
    return `00000000-0000-4000-8000-${nextId.toString(16).padStart(12, '0')}`;
}

function phrase(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        phrase: 'moon landing',
        firstUsedAt: NOW - 1000,
        lastUsedAt: NOW,
        useCount: 3,
        openCount: 1,
        lastMatchCount: 412,
        ...overrides,
    };
}

function image(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { id: 'PIA12235', frameWidth: 1024, frameHeight: 768, title: 'Gale crater', ...overrides };
}

function polygon(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: '7f3a',
        imageId: 'PIA12235',
        vertices: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
        ],
        rotation: 0,
        colorIndex: 0,
        order: 0,
        createdAt: NOW - 5000,
        changedAt: NOW,
        ...overrides,
    };
}

function change(body: Record<string, unknown>): Record<string, unknown> {
    return { id: uuid(), madeAt: NOW, baseCursor: 0, ...body };
}

function push(changes: Record<string, unknown>[], overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return { dataVersion: 1, sentAt: NOW, changes, ...overrides };
}

const EVERY_OP = [
    { op: 'phrase.put', phrase: phrase() },
    { op: 'phrase.remove', phrase: 'moon landing' },
    { op: 'history.clear' },
    { op: 'image.put', image: image() },
    { op: 'polygon.put', polygon: polygon(), image: image() },
    { op: 'polygon.remove', polygonId: '7f3a', imageId: 'PIA12235' },
    { op: 'image.clear', imageId: 'PIA12235' },
];

describe('sync wire schemas', () => {
    describe('changeSchema', () => {
        it.each(EVERY_OP)('FR-026: accepts a valid $op', body => {
            expect(changeSchema.safeParse(change(body)).success).toBe(true);
        });

        it('FR-026: refuses an unknown op', () => {
            expect(changeSchema.safeParse(change({ op: 'phrase.rename', phrase: 'moon' })).success).toBe(false);
        });

        it('FR-026: refuses unknown fields anywhere in a change', () => {
            expect(changeSchema.safeParse({ ...change({ op: 'history.clear' }), accountId: 'a' }).success).toBe(false);
            expect(changeSchema.safeParse(change({ op: 'phrase.put', phrase: phrase({ extra: 1 }) })).success).toBe(
                false,
            );
            expect(changeSchema.safeParse(change({ op: 'image.put', image: image({ url: 'x' }) })).success).toBe(false);
            const vertex = { x: 0, y: 0, z: 1 };
            const withZ = polygon({ vertices: [vertex, vertex, vertex] });
            expect(changeSchema.safeParse(change({ op: 'polygon.put', polygon: withZ, image: image() })).success).toBe(
                false,
            );
        });

        it('FR-026: every change has a UUID id, an epoch madeAt and a non-negative integer baseCursor', () => {
            const body = { op: 'history.clear' };
            expect(changeSchema.safeParse({ ...change(body), id: 'not-a-uuid' }).success).toBe(false);
            expect(changeSchema.safeParse({ ...change(body), madeAt: -1 }).success).toBe(false);
            expect(changeSchema.safeParse({ ...change(body), madeAt: 1.5 }).success).toBe(false);
            expect(changeSchema.safeParse({ ...change(body), baseCursor: -1 }).success).toBe(false);
            const { baseCursor: _omitted, ...withoutCursor } = change(body);
            expect(changeSchema.safeParse(withoutCursor).success).toBe(false);
        });

        it('FR-026: a phrase on the wire is normalised — trimmed, single spaces, lower-case', () => {
            const put = (text: string): boolean =>
                changeSchema.safeParse(change({ op: 'phrase.put', phrase: phrase({ phrase: text }) })).success;
            const remove = (text: string): boolean =>
                changeSchema.safeParse(change({ op: 'phrase.remove', phrase: text })).success;
            expect(put('moon landing')).toBe(true);
            expect(put(' moon landing')).toBe(false);
            expect(put('moon  landing')).toBe(false);
            expect(put('Moon landing')).toBe(false);
            expect(put('moon\tlanding')).toBe(false);
            expect(put('?!')).toBe(false);
            expect(remove('Moon')).toBe(false);
            expect(remove('moon')).toBe(true);
        });

        it('FR-026: a phrase keeps the history limits — 2–100 characters, counts in range', () => {
            expect(phraseRecordSchema.safeParse(phrase({ phrase: 'a' })).success).toBe(false);
            expect(phraseRecordSchema.safeParse(phrase({ phrase: 'a'.repeat(101) })).success).toBe(false);
            expect(phraseRecordSchema.safeParse(phrase({ phrase: 'a'.repeat(100) })).success).toBe(true);
            expect(phraseRecordSchema.safeParse(phrase({ useCount: 0 })).success).toBe(false);
            expect(phraseRecordSchema.safeParse(phrase({ openCount: -1 })).success).toBe(false);
        });

        it('FR-026: a polygon keeps the editor limits — 3–50 finite vertices — and needs changedAt', () => {
            const put = (overrides: Record<string, unknown>): boolean =>
                changeSchema.safeParse(change({ op: 'polygon.put', polygon: polygon(overrides), image: image() }))
                    .success;
            const many = Array.from({ length: MAX_POLYGON_VERTICES + 1 }, (_, i) => ({ x: i, y: i }));
            expect(put({ vertices: many })).toBe(false);
            expect(put({ vertices: many.slice(0, MAX_POLYGON_VERTICES) })).toBe(true);
            expect(put({ vertices: many.slice(0, 2) })).toBe(false);
            expect(put({ rotation: Number.POSITIVE_INFINITY })).toBe(false);
            expect(put({ changedAt: undefined })).toBe(false);
        });

        it('FR-026: an image title is optional, 1–500 characters', () => {
            const put = (overrides: Record<string, unknown>): boolean =>
                changeSchema.safeParse(change({ op: 'image.put', image: image(overrides) })).success;
            expect(put({ title: undefined })).toBe(true);
            expect(put({ title: 'a'.repeat(MAX_IMAGE_TITLE_LENGTH) })).toBe(true);
            expect(put({ title: '' })).toBe(false);
            expect(put({ title: 'a'.repeat(MAX_IMAGE_TITLE_LENGTH + 1) })).toBe(false);
            expect(put({ frameWidth: 0 })).toBe(false);
        });

        it('FR-026: a polygon.put carries the image the polygon belongs to', () => {
            const result = changeSchema.safeParse(
                change({ op: 'polygon.put', polygon: polygon(), image: image({ id: 'PIA00001' }) }),
            );
            expect(result.success).toBe(false);
            expect(result.error?.issues[0]?.path).toEqual(['image', 'id']);
            expect(changeSchema.safeParse(change({ op: 'polygon.put', image: image() })).success).toBe(false);
            expect(changeSchema.safeParse(change({ op: 'polygon.put', polygon: polygon() })).success).toBe(false);
        });
    });

    describe('bounds by the tier 1 rules (QA 2026-12-04 SPEC-GAP, owner 2026-12-04)', () => {
        const paths = (body: Record<string, unknown>): string[] =>
            changeSchema.safeParse(change(body)).error?.issues.map(issue => issue.path.join('.')) ?? [];
        const isPhrase = (overrides: Record<string, unknown>): boolean =>
            phraseRecordSchema.safeParse(phrase(overrides)).success;
        const isPolygon = (overrides: Record<string, unknown>, frame: Record<string, unknown> = {}): boolean =>
            changeSchema.safeParse(change({ op: 'polygon.put', polygon: polygon(overrides), image: image(frame) }))
                .success;

        it('FR-026: phrase counts are whole numbers ≥ 0 (a use ≥ 1)', () => {
            expect(isPhrase({ useCount: 1, openCount: 0, lastMatchCount: 0 })).toBe(true);
            expect(isPhrase({ useCount: Number.MAX_SAFE_INTEGER, lastMatchCount: Number.MAX_SAFE_INTEGER })).toBe(true);
            expect(isPhrase({ useCount: 1.5 })).toBe(false);
            expect(isPhrase({ openCount: 0.5 })).toBe(false);
            expect(isPhrase({ lastMatchCount: 2.5 })).toBe(false);
            expect(isPhrase({ useCount: 1e300 })).toBe(false);
            expect(isPhrase({ lastMatchCount: -1 })).toBe(false);
        });

        it('FR-026: a phrase is first used no later than it was last used', () => {
            expect(isPhrase({ firstUsedAt: NOW, lastUsedAt: NOW })).toBe(true);
            expect(paths({ op: 'phrase.put', phrase: phrase({ firstUsedAt: NOW + 1, lastUsedAt: NOW }) })).toEqual([
                'phrase.firstUsedAt',
            ]);
        });

        it('FR-026: a rotation is finite and normalised to (−π, π]', () => {
            expect(isPolygon({ rotation: Math.PI })).toBe(true);
            expect(isPolygon({ rotation: -Math.PI + 1e-9 })).toBe(true);
            // How the editor's normaliseAngle may land a hair above π after floating point.
            expect(isPolygon({ rotation: Math.PI + 1e-12 })).toBe(true);
            expect(isPolygon({ rotation: -Math.PI })).toBe(false);
            expect(isPolygon({ rotation: Math.PI + 1e-6 })).toBe(false);
            expect(isPolygon({ rotation: 720 })).toBe(false);
            expect(isPolygon({ rotation: -1e308 })).toBe(false);
        });

        it('FR-026: a colour is a whole palette index', () => {
            expect(isPolygon({ colorIndex: 0 })).toBe(true);
            expect(isPolygon({ colorIndex: POLYGON_PALETTE_SIZE - 1 })).toBe(true);
            expect(isPolygon({ colorIndex: POLYGON_PALETTE_SIZE })).toBe(false);
            expect(isPolygon({ colorIndex: 1.5 })).toBe(false);
            expect(isPolygon({ colorIndex: 99_999 })).toBe(false);
        });

        it('FR-026: image and polygon ids are 1–200 characters, wherever they appear', () => {
            const id = 'a'.repeat(MAX_ENTITY_ID_LENGTH);
            const long = 'a'.repeat(MAX_ENTITY_ID_LENGTH + 1);
            expect(isPolygon({ id, imageId: id }, { id })).toBe(true);
            expect(paths({ op: 'polygon.put', polygon: polygon({ id: long }), image: image() })).toEqual([
                'polygon.id',
            ]);
            expect(paths({ op: 'image.put', image: image({ id: long }) })).toEqual(['image.id']);
            expect(paths({ op: 'polygon.remove', polygonId: long, imageId: long })).toEqual(['polygonId', 'imageId']);
            expect(paths({ op: 'image.clear', imageId: '' })).toEqual(['imageId']);
        });

        it('FR-026: a frame is a positive whole number of pixels', () => {
            const put = (overrides: Record<string, unknown>): string[] =>
                paths({ op: 'image.put', image: image(overrides) });
            expect(put({ frameWidth: 1, frameHeight: 1 })).toEqual([]);
            expect(put({ frameWidth: 0 })).toEqual(['image.frameWidth']);
            expect(put({ frameHeight: 1.5 })).toEqual(['image.frameHeight']);
        });

        it('FR-026: vertices are finite and within the frame grown by its diagonal on each side — any rotation of an in-frame polygon fits', () => {
            // image(): 1024 × 768, diagonal 1280.
            const at = (x: number, y: number): Record<string, unknown> => ({
                vertices: [
                    { x, y },
                    { x: 10, y: 0 },
                    { x: 10, y: 10 },
                ],
            });
            expect(isPolygon(at(-1280, -1280))).toBe(true);
            expect(isPolygon(at(1024 + 1280, 768 + 1280))).toBe(true);
            expect(paths({ op: 'polygon.put', polygon: polygon(at(-1280.5, 0)), image: image() })).toEqual([
                'polygon.vertices.0.x',
            ]);
            expect(paths({ op: 'polygon.put', polygon: polygon(at(0, 768 + 1280.5)), image: image() })).toEqual([
                'polygon.vertices.0.y',
            ]);
            expect(isPolygon(at(1e300, 0))).toBe(false);
            expect(isPolygon(at(4900, 0), { frameWidth: 1000, frameHeight: 1000 })).toBe(false);
        });

        it('FR-026: a device reading a pull refuses a polygon outside its image, when the page carries both', () => {
            const records = (x: number): Record<string, unknown>[] => [
                { seq: 1, kind: 'image', key: 'PIA12235', image: image() },
                {
                    seq: 2,
                    kind: 'polygon',
                    key: '7f3a',
                    removed: false,
                    polygon: polygon({
                        vertices: [
                            { x, y: 0 },
                            { x: 10, y: 0 },
                            { x: 10, y: 10 },
                        ],
                    }),
                },
            ];
            const pull = (x: number): boolean =>
                pullResultSchema.safeParse({
                    records: records(x),
                    cursor: 2,
                    hasMore: false,
                    quota: { annotatedImages: 1, limit: 500 },
                    serverTime: NOW,
                    dataVersion: 1,
                }).success;
            expect(pull(2304)).toBe(true);
            expect(pull(2305)).toBe(false);
            expect(pull(1e300)).toBe(false);
        });
    });

    describe('times (QA re-test 2026-12-05 SPEC-GAP, owner 2026-12-05)', () => {
        const paths = (body: Record<string, unknown>): string[] =>
            changeSchema.safeParse(change(body)).error?.issues.map(issue => issue.path.join('.')) ?? [];
        const polygonPut = (overrides: Record<string, unknown>): Record<string, unknown> => ({
            op: 'polygon.put',
            polygon: polygon(overrides),
            image: image(),
        });

        it('FR-026: every synced time is a whole number of milliseconds from 0', () => {
            expect(paths({ op: 'phrase.put', phrase: phrase({ firstUsedAt: 0, lastUsedAt: 0 }) })).toEqual([]);
            expect(paths(polygonPut({ createdAt: 0, changedAt: 0 }))).toEqual([]);
            expect(paths({ op: 'phrase.put', phrase: phrase({ firstUsedAt: -5 }) })).toEqual(['phrase.firstUsedAt']);
            expect(paths({ op: 'phrase.put', phrase: phrase({ lastUsedAt: NOW + 0.5 }) })).toEqual([
                'phrase.lastUsedAt',
            ]);
            expect(paths(polygonPut({ createdAt: -1 }))).toEqual(['polygon.createdAt']);
            expect(paths(polygonPut({ changedAt: NOW + 0.5 }))).toEqual(['polygon.changedAt']);
            expect(paths({ op: 'history.clear', madeAt: -1 })).toEqual(['madeAt']);
            const clear = [change({ op: 'history.clear' })];
            expect(pushChangesSchema.safeParse(push(clear, { sentAt: 1.5 })).success).toBe(false);
        });

        it('FR-026: a polygon is created no later than it last changed', () => {
            expect(paths(polygonPut({ createdAt: NOW, changedAt: NOW }))).toEqual([]);
            expect(paths(polygonPut({ createdAt: NOW + 1, changedAt: NOW }))).toEqual(['polygon.createdAt']);
        });

        it("QA 2026-12-05 re-test 2 BUG 2, FR-014, FR-026: only a change made more than a day ahead once rebased onto the server's clock is named; a device clock off by days is not", () => {
            expect(MAX_CLOCK_AHEAD_MS).toBe(24 * 60 * 60 * 1000);
            const DAY = MAX_CLOCK_AHEAD_MS;
            // A device two days fast: its times and its send are both ahead, so rebased they are now.
            const fast = NOW + 2 * DAY;
            const fastPush = push(
                [
                    change({ op: 'phrase.put', phrase: phrase({ firstUsedAt: fast, lastUsedAt: fast }), madeAt: fast }),
                    change({ ...polygonPut({ createdAt: fast, changedAt: fast }), madeAt: fast }),
                ],
                { sentAt: fast },
            );
            expect(timesAhead(pushChangesSchema.parse(fastPush))).toEqual([]);
            // A device three days slow re-sending a phrase pulled from the account: its times are the account's.
            const slow = NOW - 3 * DAY;
            const slowPush = push(
                [change({ op: 'phrase.put', phrase: phrase({ firstUsedAt: NOW, lastUsedAt: NOW }), madeAt: slow })],
                { sentAt: slow },
            );
            expect(timesAhead(pushChangesSchema.parse(slowPush))).toEqual([]);
            // A clock set back after the change was made: made more than a day after the push was sent.
            const setBack = push(
                [
                    change({ op: 'history.clear', madeAt: NOW + DAY }),
                    change({ op: 'history.clear', madeAt: NOW + DAY + 1 }),
                ],
                { sentAt: NOW },
            );
            expect(timesAhead(pushChangesSchema.parse(setBack))).toEqual([['changes', 1, 'madeAt']]);
            expect(timesAhead(pushChangesSchema.parse(push(EVERY_OP.map(change))))).toEqual([]);
        });
    });

    describe('pushChangesSchema', () => {
        it('FR-026: accepts a batch of every op', () => {
            expect(pushChangesSchema.safeParse(push(EVERY_OP.map(change))).success).toBe(true);
        });

        it('FR-026: a batch holds 1–100 changes', () => {
            const many = Array.from({ length: PUSH_MAX_CHANGES + 1 }, () => change({ op: 'history.clear' }));
            expect(pushChangesSchema.safeParse(push([])).success).toBe(false);
            expect(pushChangesSchema.safeParse(push(many.slice(0, PUSH_MAX_CHANGES))).success).toBe(true);
            expect(pushChangesSchema.safeParse(push(many)).success).toBe(false);
        });

        it('FR-015: change ids are unique within a batch', () => {
            const first = change({ op: 'history.clear' });
            const result = pushChangesSchema.safeParse(push([first, { ...first }]));
            expect(result.success).toBe(false);
            expect(result.error?.issues[0]?.path).toEqual(['changes', 1, 'id']);
        });

        it('FR-026: dataVersion is an integer ≥ 1, sentAt an epoch, and nothing else is allowed', () => {
            const one = [change({ op: 'history.clear' })];
            expect(pushChangesSchema.safeParse(push(one, { dataVersion: 0 })).success).toBe(false);
            expect(pushChangesSchema.safeParse(push(one, { sentAt: 'now' })).success).toBe(false);
            expect(pushChangesSchema.safeParse(push(one, { accountId: 'b' })).success).toBe(false);
        });
    });

    describe('pullQuerySchema', () => {
        it('FR-009: reads the query string and defaults the page size', () => {
            expect(pullQuerySchema.parse({ since: '0', dataVersion: '1' })).toEqual({
                since: 0,
                limit: PULL_DEFAULT_LIMIT,
                dataVersion: 1,
            });
            expect(pullQuerySchema.parse({ since: '42', limit: '10', dataVersion: '2' })).toEqual({
                since: 42,
                limit: 10,
                dataVersion: 2,
            });
        });

        it('FR-026: refuses anything but plain non-negative integers in range', () => {
            const ok = { since: '0', dataVersion: '1' };
            expect(pullQuerySchema.safeParse({ ...ok, since: '-1' }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ ...ok, since: '1.5' }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ ...ok, since: '' }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ ...ok, since: '0x10' }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ ...ok, limit: '0' }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ ...ok, limit: String(PULL_MAX_LIMIT + 1) }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ ...ok, limit: String(PULL_MAX_LIMIT) }).success).toBe(true);
            expect(pullQuerySchema.safeParse({ ...ok, dataVersion: '0' }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ since: '0' }).success).toBe(false);
            expect(pullQuerySchema.safeParse({ ...ok, page: '2' }).success).toBe(false);
        });
    });

    describe('syncRecordSchema', () => {
        const RECORDS = [
            { seq: 1, kind: 'phrase', key: 'moon landing', removed: false, phrase: phrase() },
            { seq: 2, kind: 'phrase', key: 'moon landing', removed: true },
            { seq: 3, kind: 'image', key: 'PIA12235', image: image() },
            { seq: 4, kind: 'polygon', key: '7f3a', removed: false, polygon: polygon() },
            { seq: 5, kind: 'polygon', key: '7f3a', removed: true, imageId: 'PIA12235' },
        ];

        it.each(RECORDS)('FR-026: reads a $kind record (seq $seq)', record => {
            expect(syncRecordSchema.parse(record)).toEqual(record);
        });

        it('FR-026: a device refuses a record it cannot read', () => {
            expect(syncRecordSchema.safeParse({ seq: 6, kind: 'phrase', key: 'x', removed: false }).success).toBe(
                false,
            );
            expect(syncRecordSchema.safeParse({ seq: 6, kind: 'polygon', key: '7f3a', removed: true }).success).toBe(
                false,
            );
            expect(syncRecordSchema.safeParse({ seq: 0, kind: 'image', key: 'PIA12235', image: image() }).success).toBe(
                false,
            );
            expect(syncRecordSchema.safeParse({ seq: 6, kind: 'comment', key: 'x' }).success).toBe(false);
        });
    });

    describe('push and pull results', () => {
        const QUOTA = { annotatedImages: 12, limit: 500 };
        const RECORD = { seq: 41, kind: 'polygon', key: '7f3a', removed: false, polygon: polygon() };

        it('FR-015, FR-027: a push answers every change with its outcome', () => {
            const result = {
                results: [
                    { id: uuid(), outcome: 'applied', record: RECORD },
                    { id: uuid(), outcome: 'superseded', record: { ...RECORD, seq: 38 } },
                    { id: uuid(), outcome: 'over-quota' },
                ],
                trimmed: [{ imageId: 'PIA12235', title: 'Gale crater' }, { imageId: 'PIA00001' }],
                quota: { annotatedImages: 500, limit: 500 },
                serverTime: NOW,
                dataVersion: 1,
            };
            expect(pushResultSchema.parse(result)).toEqual(result);
            const quotaWithRecord = { ...result, results: [{ id: uuid(), outcome: 'over-quota', record: RECORD }] };
            expect(pushResultSchema.safeParse(quotaWithRecord).success).toBe(false);
        });

        it('FR-012: a range clear is answered without a record — its tombstones arrive with the next pull', () => {
            const result = {
                results: [
                    { id: uuid(), outcome: 'applied' },
                    { id: uuid(), outcome: 'superseded' },
                ],
                trimmed: [],
                quota: QUOTA,
                serverTime: NOW,
                dataVersion: 1,
            };

            expect(pushResultSchema.parse(result)).toEqual(result);
        });

        it('FR-009: a pull returns records, the cursor and whether more follow', () => {
            const page = {
                records: [RECORD],
                cursor: 41,
                hasMore: false,
                quota: QUOTA,
                serverTime: NOW,
                dataVersion: 1,
            };
            expect(pullResultSchema.parse(page)).toEqual(page);
            expect(pullResultSchema.safeParse({ ...page, cursor: -1 }).success).toBe(false);
            expect(pullResultSchema.safeParse({ ...page, records: [{ ...RECORD, kind: 'note' }] }).success).toBe(false);
        });
    });

    describe('reading a pull page record by record (re-review 2026-12-05)', () => {
        const QUOTA = { annotatedImages: 1, limit: 500 };
        const LONG_ID = 'x'.repeat(MAX_ENTITY_ID_LENGTH + 1);
        const page = (records: unknown[], overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
            records,
            cursor: 9,
            hasMore: false,
            quota: QUOTA,
            serverTime: NOW,
            dataVersion: 1,
            ...overrides,
        });

        it('FR-026: the page itself is read strictly; its records are read later, one by one', () => {
            const bad = { seq: 2, kind: 'image', key: LONG_ID, image: image({ id: LONG_ID }) };
            expect(pullPageSchema.safeParse(page([bad])).success).toBe(true);
            expect(pullPageSchema.safeParse(page([], { cursor: -1 })).success).toBe(false);
            expect(pullPageSchema.safeParse(page([], { extra: true })).success).toBe(false);
            expect(pullPageSchema.safeParse(page([], { dataVersion: undefined })).success).toBe(false);
            expect(pullPageSchema.safeParse({ ...page([]), records: 'none' }).success).toBe(false);
        });

        it('FR-026: a record this version cannot read is skipped with its kind, place and reason; the others are kept', () => {
            const good = [
                { seq: 1, kind: 'phrase', key: 'moon landing', removed: false, phrase: phrase() },
                { seq: 3, kind: 'image', key: 'PIA12235', image: image() },
            ];
            const unreadable = [
                { seq: 2, kind: 'image', key: LONG_ID, image: image({ id: LONG_ID }) },
                { seq: 4, kind: 'note', key: 'n1' },
                'not a record',
            ];
            const { records, skipped } = readPullRecords([
                good[0],
                unreadable[0],
                good[1],
                unreadable[1],
                unreadable[2],
            ]);
            expect(records).toEqual(good);
            expect(skipped).toEqual([
                { index: 1, seq: 2, kind: 'image', reason: expect.stringContaining('key') },
                { index: 3, seq: 4, kind: 'note', reason: expect.any(String) },
                { index: 4, seq: null, kind: null, reason: expect.any(String) },
            ]);
            // No user data in a reason: neither the key nor the phrase.
            expect(JSON.stringify(skipped)).not.toContain(LONG_ID);
        });

        it("FR-026: a polygon outside its image's frame on the same page is skipped, not the page", () => {
            const outside = polygon({
                vertices: [
                    { x: 1e300, y: 0 },
                    { x: 10, y: 0 },
                    { x: 10, y: 10 },
                ],
            });
            const records = [
                { seq: 1, kind: 'image', key: 'PIA12235', image: image() },
                { seq: 2, kind: 'polygon', key: '7f3a', removed: false, polygon: outside },
                { seq: 3, kind: 'polygon', key: '8b4c', removed: false, polygon: polygon({ id: '8b4c' }) },
            ];
            const read = readPullRecords(records);
            expect(read.records.map(record => record.seq)).toEqual([1, 3]);
            expect(read.skipped).toEqual([{ index: 1, seq: 2, kind: 'polygon', reason: expect.any(String) }]);
        });
    });
});
