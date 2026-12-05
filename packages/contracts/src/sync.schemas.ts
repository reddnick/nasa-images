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
    MAX_POLYGON_VERTICES,
    MIN_POLYGON_VERTICES,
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

/** Epoch milliseconds on some clock: the device's in a change, the server's in an answer. */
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

export const phraseRecordSchema = z.strictObject({ ...rememberedQueryDtoSchema.shape, phrase: phraseTextSchema });

export const imageRecordSchema = z.strictObject({ ...persistedImageSchema.shape });

export const polygonRecordSchema = z.strictObject({
    ...persistedPolygonSchema.shape,
    vertices: z.readonly(
        z
            .array(z.strictObject({ ...vertexSchema.shape }))
            .check(z.minLength(MIN_POLYGON_VERTICES), z.maxLength(MAX_POLYGON_VERTICES)),
    ),
    changedAt: z.number(),
});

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
        ),
    z.strictObject({
        op: z.literal('polygon.remove'),
        ...changeBase,
        polygonId: entityIdSchema,
        imageId: entityIdSchema,
    }),
    z.strictObject({ op: z.literal('image.clear'), ...changeBase, imageId: entityIdSchema }),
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
    z.strictObject({ seq: seqSchema, kind: z.literal('image'), key: entityIdSchema, image: imageRecordSchema }),
    z.discriminatedUnion('removed', [
        z.strictObject({
            seq: seqSchema,
            kind: z.literal('polygon'),
            key: entityIdSchema,
            removed: z.literal(false),
            polygon: polygonRecordSchema,
        }),
        z.strictObject({
            seq: seqSchema,
            kind: z.literal('polygon'),
            key: entityIdSchema,
            removed: z.literal(true),
            imageId: entityIdSchema,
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
    trimmed: z.array(z.strictObject({ imageId: entityIdSchema, title: z.optional(imageTitleSchema) })),
    quota: syncQuotaSchema,
    serverTime: epochMsSchema,
    dataVersion: dataVersionSchema,
});

/** `data` of a `GET /sync/changes` answer. */
export const pullResultSchema = z.strictObject({
    records: z.array(syncRecordSchema),
    cursor: cursorSchema,
    hasMore: z.boolean(),
    quota: syncQuotaSchema,
    serverTime: epochMsSchema,
    dataVersion: dataVersionSchema,
});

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
