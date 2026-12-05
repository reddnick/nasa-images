import * as z from 'zod/mini';

import {
    entityIdSchema,
    imageTitleSchema,
    persistedImageSchema,
    persistedPolygonSchema,
    vertexSchema,
} from './annotations.schemas.js';
import { rememberedQueryDtoSchema } from './history.schemas.js';
import {
    MAX_CLOCK_AHEAD_MS,
    MAX_ENTITY_ID_LENGTH,
    MAX_POLYGON_VERTICES,
    MIN_POLYGON_VERTICES,
    POLYGON_PALETTE_SIZE,
    PULL_DEFAULT_LIMIT,
    PULL_MAX_LIMIT,
    PUSH_MAX_CHANGES,
} from './limits.js';

/**
 * The sync wire format (sync plan § Wire schemas, ADR-0009). The item shapes
 * are the tier 1 persisted shapes, not copies of them, so the account accepts
 * exactly what the source features accept (FR-026). Every object is strict:
 * an unknown field is refused, never stripped — a device that dropped a field
 * it cannot read would write the item back without it (FR-026).
 */

/**
 * Epoch milliseconds on some clock: the device's in a change, the server's in an answer. Every synced
 * time is one — a whole number from 0 (owner 2026-12-05, QA re-test SPEC-GAP); how far ahead of the
 * server's clock it may be is the server's check (`timesAhead`), since only it knows its clock.
 */
const epochMsSchema = z.int().check(z.nonnegative());

/** A position in the account's change order; 0 = nothing seen yet. */
const cursorSchema = z.int().check(z.nonnegative());

/** The version of the data shapes a device or the server speaks (FR-026). */
const dataVersionSchema = z.int().check(z.gte(1));

/**
 * A phrase as the history keys it (query-history FR-002): trimmed, single
 * spaces, lower-case, with at least one letter or digit.
 */
function isNormalisedPhrase(phrase: string): boolean {
    return phrase === phrase.trim().replace(/\s+/g, ' ').toLowerCase() && /[\p{L}\p{N}]/u.test(phrase);
}

export const phraseTextSchema = z
    .string()
    .check(
        z.minLength(2),
        z.maxLength(100),
        z.refine(isNormalisedPhrase, { message: 'The phrase must be normalised: trimmed, single spaces, lower-case' }),
    );

/*
 * Bounds by the tier 1 rules (QA 2026-12-04 SPEC-GAP, owner 2026-12-04): on the wire only — the server
 * refuses a change outside them (422 with the field's path) and a device refuses a pull page holding one
 * (unreadable). The tier 1 storage shapes stay as they were, so nothing a device saved is dropped on load;
 * everything a device makes under the tier 1 rules is inside these bounds.
 */

/** An image or polygon id: 1–200 characters. */
export const wireIdSchema = entityIdSchema.check(z.maxLength(MAX_ENTITY_ID_LENGTH));

/** A count of the history: a whole number ≥ 0. */
const countSchema = z.int().check(z.nonnegative());

/**
 * How far above π a stored rotation may be: the editor's `normaliseAngle` maps a hair above −π to a hair
 * above π after floating point, and that rotation is the device's own valid data.
 */
const ROTATION_TOLERANCE = 1e-9;

export const phraseRecordSchema = z
    .strictObject({
        ...rememberedQueryDtoSchema.shape,
        phrase: phraseTextSchema,
        firstUsedAt: epochMsSchema,
        lastUsedAt: epochMsSchema,
        useCount: z.int().check(z.gte(1)),
        openCount: countSchema,
        lastMatchCount: countSchema,
    })
    .check(
        z.refine(record => record.firstUsedAt <= record.lastUsedAt, {
            message: 'A phrase is first used no later than it was last used',
            path: ['firstUsedAt'],
        }),
    );

/** A frame side: a positive whole number of pixels. */
const frameSideSchema = z.int().check(z.gte(1));

export const imageRecordSchema = z.strictObject({
    ...persistedImageSchema.shape,
    id: wireIdSchema,
    frameWidth: frameSideSchema,
    frameHeight: frameSideSchema,
});

export const polygonRecordSchema = z
    .strictObject({
        ...persistedPolygonSchema.shape,
        id: wireIdSchema,
        imageId: wireIdSchema,
        vertices: z.readonly(
            z
                .array(z.strictObject({ ...vertexSchema.shape }))
                .check(z.minLength(MIN_POLYGON_VERTICES), z.maxLength(MAX_POLYGON_VERTICES)),
        ),
        rotation: z.number().check(z.gt(-Math.PI), z.lte(Math.PI + ROTATION_TOLERANCE)),
        colorIndex: z.int().check(z.nonnegative(), z.lt(POLYGON_PALETTE_SIZE)),
        createdAt: epochMsSchema,
        changedAt: epochMsSchema,
    })
    .check(
        z.refine(record => record.createdAt <= record.changedAt, {
            message: 'A polygon is created no later than it last changed',
            path: ['createdAt'],
        }),
    );

interface Frame {
    readonly frameWidth: number;
    readonly frameHeight: number;
}

/**
 * Where a polygon's vertices may be: the frame grown by its diagonal on each side. Vertices are stored
 * unrotated around a centre the editor keeps inside the frame (polygon-editor FR-019, FR-020), and a vertex
 * of an in-frame polygon is never further than the diagonal from it — so any rotation fits, and a vertex a
 * rotation pushed outside (polygon-editor Edge Cases) is still accepted. An issue per coordinate outside.
 */
function verticesOutside(
    vertices: readonly { readonly x: number; readonly y: number }[],
    frame: Frame,
    path: readonly PropertyKey[],
): z.core.$ZodRawIssue[] {
    const margin = Math.hypot(frame.frameWidth, frame.frameHeight);
    const issues: z.core.$ZodRawIssue[] = [];
    vertices.forEach((vertex, index) => {
        const sides = [
            ['x', vertex.x, frame.frameWidth],
            ['y', vertex.y, frame.frameHeight],
        ] as const;
        for (const [axis, value, side] of sides) {
            if (value >= -margin && value <= side + margin) continue;
            issues.push({
                code: 'custom',
                message: "A vertex must lie within the image's frame grown by its diagonal",
                path: [...path, 'vertices', index, axis],
                input: value,
            });
        }
    });
    return issues;
}

/** Every change: a random id (receipts, FR-015), the device's clock when made, the cursor its author had pulled. */
const changeBase = { id: z.uuid(), madeAt: epochMsSchema, baseCursor: cursorSchema };

export const changeSchema = z.discriminatedUnion('op', [
    z.strictObject({ op: z.literal('phrase.put'), ...changeBase, phrase: phraseRecordSchema }),
    z.strictObject({ op: z.literal('phrase.remove'), ...changeBase, phrase: phraseTextSchema }),
    z.strictObject({ op: z.literal('history.clear'), ...changeBase }),
    z.strictObject({ op: z.literal('image.put'), ...changeBase, image: imageRecordSchema }),
    z
        .strictObject({
            op: z.literal('polygon.put'),
            ...changeBase,
            polygon: polygonRecordSchema,
            image: imageRecordSchema,
        })
        .check(
            z.refine(change => change.polygon.imageId === change.image.id, {
                message: "The image must be the polygon's image",
                path: ['image', 'id'],
            }),
            z.superRefine((change, ctx) => {
                ctx.issues.push(...verticesOutside(change.polygon.vertices, change.image, ['polygon']));
            }),
        ),
    z.strictObject({
        op: z.literal('polygon.remove'),
        ...changeBase,
        polygonId: wireIdSchema,
        imageId: wireIdSchema,
    }),
    z.strictObject({ op: z.literal('image.clear'), ...changeBase, imageId: wireIdSchema }),
]);

export const pushChangesSchema = z
    .strictObject({
        dataVersion: dataVersionSchema,
        sentAt: epochMsSchema,
        changes: z.array(changeSchema).check(z.minLength(1), z.maxLength(PUSH_MAX_CHANGES)),
    })
    .check(
        z.superRefine((push, ctx) => {
            const seen = new Set<string>();
            push.changes.forEach((change, index) => {
                if (seen.has(change.id)) {
                    ctx.issues.push({
                        code: 'custom',
                        message: 'Change ids must be unique within a push',
                        path: ['changes', index, 'id'],
                        input: change.id,
                    });
                }
                seen.add(change.id);
            });
        }),
    );

/** A place in a push, as a validation issue names it: `['changes', 0, 'madeAt']`. */
export type PushPath = readonly (string | number)[];

/** Every time a push carries — `sentAt`, each change's `madeAt` and its item's times — with its path. */
function pushTimes(push: PushChanges): { readonly path: PushPath; readonly at: number }[] {
    const times: { path: PushPath; at: number }[] = [{ path: ['sentAt'], at: push.sentAt }];
    push.changes.forEach((change, index) => {
        times.push({ path: ['changes', index, 'madeAt'], at: change.madeAt });
        if (change.op === 'phrase.put') {
            times.push({ path: ['changes', index, 'phrase', 'firstUsedAt'], at: change.phrase.firstUsedAt });
            times.push({ path: ['changes', index, 'phrase', 'lastUsedAt'], at: change.phrase.lastUsedAt });
        }
        if (change.op === 'polygon.put') {
            times.push({ path: ['changes', index, 'polygon', 'createdAt'], at: change.polygon.createdAt });
            times.push({ path: ['changes', index, 'polygon', 'changedAt'], at: change.polygon.changedAt });
        }
    });
    return times;
}

/**
 * FR-026 (owner 2026-12-05): the times of a push later than the server's clock `now` plus a day of clock
 * skew (`MAX_CLOCK_AHEAD_MS`), by path, in the order the push carries them. Empty when every time fits.
 */
export function timesAhead(push: PushChanges, now: number): PushPath[] {
    const latest = now + MAX_CLOCK_AHEAD_MS;
    return pushTimes(push)
        .filter(time => time.at > latest)
        .map(time => time.path);
}

/**
 * A query-string integer: digits only — no sign, no fraction, no hex, no blank (all of which `Number()` accepts).
 * The digits are a string in OpenAPI; the bounds of the number they carry are added to it as `minimum` and
 * `maximum` (QA 2026-12-04: the JSON Schema of a pipe's input says only "string").
 */
function queryInt(min: number, max = Number.MAX_SAFE_INTEGER): z.ZodMiniType<number, string> {
    return z
        .pipe(
            z.pipe(z.string().check(z.regex(/^\d{1,15}$/)), z.transform(Number)),
            z.int().check(z.gte(min), z.lte(max)),
        )
        .register(
            z.globalRegistry,
            max === Number.MAX_SAFE_INTEGER ? { minimum: min } : { minimum: min, maximum: max },
        );
}

/**
 * `GET /sync/changes` query: the values arrive as strings and leave as numbers. `limit` falls back to the
 * query string `"500"` (a prefault, parsed like a sent value), so OpenAPI shows the default — Zod leaves a
 * transformed default out of a schema's input.
 */
export const pullQuerySchema = z.strictObject({
    since: queryInt(0),
    limit: z.prefault(queryInt(1, PULL_MAX_LIMIT), String(PULL_DEFAULT_LIMIT)),
    dataVersion: queryInt(1),
});

const seqSchema = z.int().check(z.gte(1));

/** What a pull returns and a push answers with: an item's current version or its tombstone (ADR-0009). */
export const syncRecordSchema = z.discriminatedUnion('kind', [
    z.discriminatedUnion('removed', [
        z.strictObject({
            seq: seqSchema,
            kind: z.literal('phrase'),
            key: phraseTextSchema,
            removed: z.literal(false),
            phrase: phraseRecordSchema,
        }),
        z.strictObject({ seq: seqSchema, kind: z.literal('phrase'), key: phraseTextSchema, removed: z.literal(true) }),
    ]),
    z.strictObject({ seq: seqSchema, kind: z.literal('image'), key: wireIdSchema, image: imageRecordSchema }),
    z.discriminatedUnion('removed', [
        z.strictObject({
            seq: seqSchema,
            kind: z.literal('polygon'),
            key: wireIdSchema,
            removed: z.literal(false),
            polygon: polygonRecordSchema,
        }),
        z.strictObject({
            seq: seqSchema,
            kind: z.literal('polygon'),
            key: wireIdSchema,
            removed: z.literal(true),
            imageId: wireIdSchema,
        }),
    ]),
]);

/** How many images with polygons the account holds, and how many it may (FR-027). */
export const syncQuotaSchema = z.strictObject({
    annotatedImages: z.int().check(z.nonnegative()),
    limit: z.int().check(z.gte(1)),
});

/**
 * The outcome of one pushed change. An item change carries the item's
 * current record; a range clear (`history.clear`, `image.clear`) has no one
 * item, so it carries none — the tombstones it made arrive with the pull
 * that follows every push. A refused change (`over-quota`) carries no record
 * and is sent again later.
 */
export const changeResultSchema = z.discriminatedUnion('outcome', [
    z.strictObject({ id: z.uuid(), outcome: z.literal('applied'), record: z.optional(syncRecordSchema) }),
    z.strictObject({ id: z.uuid(), outcome: z.literal('superseded'), record: z.optional(syncRecordSchema) }),
    z.strictObject({ id: z.uuid(), outcome: z.literal('over-quota') }),
]);

/** `data` of a `POST /sync/changes` answer. */
export const pushResultSchema = z.strictObject({
    results: z.array(changeResultSchema),
    /** Images that kept only their most recently changed polygons («Open questions» 2). */
    trimmed: z.array(z.strictObject({ imageId: wireIdSchema, title: z.optional(imageTitleSchema) })),
    quota: syncQuotaSchema,
    serverTime: epochMsSchema,
    dataVersion: dataVersionSchema,
});

/**
 * `data` of a `GET /sync/changes` answer. A polygon whose image is on the same page is checked against that
 * image's frame too; one whose image came earlier was checked by the server with the push that brought it.
 */
export const pullResultSchema = z
    .strictObject({
        records: z.array(syncRecordSchema),
        cursor: cursorSchema,
        hasMore: z.boolean(),
        quota: syncQuotaSchema,
        serverTime: epochMsSchema,
        dataVersion: dataVersionSchema,
    })
    .check(
        z.superRefine((page, ctx) => {
            const frames = new Map<string, Frame>();
            for (const record of page.records) if (record.kind === 'image') frames.set(record.key, record.image);
            page.records.forEach((record, index) => {
                if (record.kind !== 'polygon' || record.removed) return;
                const frame = frames.get(record.polygon.imageId);
                if (frame)
                    ctx.issues.push(...verticesOutside(record.polygon.vertices, frame, ['records', index, 'polygon']));
            });
        }),
    );

/**
 * A pull page as a device reads it (re-review 2026-12-05, FR-026): the page itself strictly — an
 * unreadable cursor, quota or version stops sync — and its records later, one by one, with
 * `readPullRecords`, so one record this version cannot read is skipped instead of stalling sync.
 */
export const pullPageSchema = z.strictObject({
    records: z.array(z.unknown()),
    cursor: cursorSchema,
    hasMore: z.boolean(),
    quota: syncQuotaSchema,
    serverTime: epochMsSchema,
    dataVersion: dataVersionSchema,
});

/** A record of a pull page the device could not read: where it was and why — never its content. */
export interface SkippedRecord {
    /** Its place in the page. */
    readonly index: number;
    readonly seq: number | null;
    readonly kind: string | null;
    /** The first problem found: its code and the path to the field, e.g. `too_big at key`. */
    readonly reason: string;
}

function fieldOf(raw: unknown, field: string): unknown {
    return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>)[field] : undefined;
}

function skippedRecord(index: number, raw: unknown, reason: string): SkippedRecord {
    const seq = fieldOf(raw, 'seq');
    const kind = fieldOf(raw, 'kind');
    return {
        index,
        seq: typeof seq === 'number' && Number.isInteger(seq) ? seq : null,
        kind: typeof kind === 'string' ? kind.slice(0, 32) : null,
        reason,
    };
}

/** The first problem found, as its code and the path to the field — never the value. */
function reasonOf(issue: { readonly code?: string; readonly path?: readonly PropertyKey[] } | undefined): string {
    if (issue === undefined) return 'unreadable';
    const code = issue.code ?? 'invalid';
    const path = (issue.path ?? []).map(String).join('.');
    return path === '' ? code : `${code} at ${path}`;
}

/** A live polygon whose image is on the same page, with a vertex outside that image's frame: the first issue. */
function outsideItsFrame(record: SyncRecord, frames: ReadonlyMap<string, Frame>): z.core.$ZodRawIssue | undefined {
    if (record.kind !== 'polygon' || record.removed) return undefined;
    const frame = frames.get(record.polygon.imageId);
    return frame === undefined ? undefined : verticesOutside(record.polygon.vertices, frame, ['polygon'])[0];
}

/**
 * FR-026 (re-review 2026-12-05): the records of a pull page, each read on its own by the wire schema; a
 * polygon whose image is on the same page is checked against that image's frame too. What this version
 * cannot read is skipped and reported — it stays in the account, and the device neither applies, nor
 * overwrites, nor removes it.
 */
export function readPullRecords(raw: readonly unknown[]): { records: SyncRecord[]; skipped: SkippedRecord[] } {
    const read: { index: number; record: SyncRecord }[] = [];
    const skipped: SkippedRecord[] = [];
    raw.forEach((candidate, index) => {
        const parsed = syncRecordSchema.safeParse(candidate);
        if (parsed.success) read.push({ index, record: parsed.data });
        else skipped.push(skippedRecord(index, candidate, reasonOf(parsed.error.issues[0])));
    });
    const frames = new Map<string, Frame>();
    for (const { record } of read) if (record.kind === 'image') frames.set(record.key, record.image);
    const records: SyncRecord[] = [];
    for (const { index, record } of read) {
        const outside = outsideItsFrame(record, frames);
        if (outside === undefined) records.push(record);
        else skipped.push(skippedRecord(index, record, reasonOf(outside)));
    }
    skipped.sort((a, b) => a.index - b.index);
    return { records, skipped };
}

export type PullPage = z.infer<typeof pullPageSchema>;
export type PhraseRecord = z.infer<typeof phraseRecordSchema>;
export type ImageRecord = z.infer<typeof imageRecordSchema>;
export type PolygonRecord = z.infer<typeof polygonRecordSchema>;
export type WireChange = z.infer<typeof changeSchema>;
export type PushChanges = z.infer<typeof pushChangesSchema>;
export type PullQuery = z.output<typeof pullQuerySchema>;
export type SyncRecord = z.infer<typeof syncRecordSchema>;
export type SyncQuota = z.infer<typeof syncQuotaSchema>;
export type ChangeResult = z.infer<typeof changeResultSchema>;
export type PushResult = z.infer<typeof pushResultSchema>;
export type PullResult = z.infer<typeof pullResultSchema>;
