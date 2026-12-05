// The sync wire format lives in @nasa-search/contracts, shared with the API's
// sync module (sync plan «Open questions» 1, answer A). The sync domain
// reaches it only through this file (apps/web/CLAUDE.md).
import {
    changeSchema,
    imageRecordSchema,
    phraseRecordSchema,
    polygonRecordSchema,
    pullPageSchema,
    pushResultSchema,
} from '@nasa-search/contracts';
import * as z from 'zod/mini';

/**
 * The version of the data shapes this app speaks to the account (FR-026): sent with every request, and an
 * answer in a newer version stops sync with a request to reload. Shared with the API.
 */
export { MAX_ANNOTATED_IMAGES, SYNC_DATA_VERSION } from '@nasa-search/contracts';
export {
    changeSchema,
    imageRecordSchema,
    phraseRecordSchema,
    polygonRecordSchema,
    pullPageSchema,
    pullResultSchema,
    pushResultSchema,
    readPullRecords,
    syncRecordSchema,
} from '@nasa-search/contracts';
export type {
    ChangeResult,
    ImageRecord,
    PhraseRecord,
    PolygonRecord,
    PullPage,
    PullResult,
    PushResult,
    SkippedRecord,
    SyncQuota,
    SyncRecord,
    WireChange,
} from '@nasa-search/contracts';

/**
 * `{ data }` around both answers. The envelope may grow (`z.object` strips);
 * `data` is strict, so a device never drops a field it cannot read and writes
 * the item back without it (FR-026). A pull page's records are read one by
 * one afterwards (`readPullRecords`, re-review 2026-12-05).
 */
export const pushEnvelopeSchema = z.object({ data: pushResultSchema });
export const pullEnvelopeSchema = z.object({ data: pullPageSchema });

/*
 * What sync keeps in the browser profile (plan «Device storage»). Read back
 * through these schemas, never trusted: an entry that fails is dropped on its
 * own, a meta that fails reads as absent (FR-015, FR-026).
 */

const nonEmptySchema = z.string().check(z.minLength(1));
const countSchema = z.int().check(z.nonnegative());

const syncFailureSchema = z.enum([
    'session-expired',
    'reload-required',
    'unreadable',
    'rejected',
    'unavailable',
    'storage-full',
]);

export const syncPhaseSchema = z.discriminatedUnion('status', [
    z.object({ status: z.literal('off') }),
    z.object({ status: z.literal('combining') }),
    z.object({ status: z.literal('up-to-date') }),
    z.object({ status: z.literal('sending') }),
    z.object({ status: z.literal('waiting'), reason: z.enum(['offline', 'quota']) }),
    z.object({ status: z.literal('failed'), reason: syncFailureSchema, retryAt: z.nullable(z.number()) }),
]);

export const outboxEntrySchema = z.object({
    accountId: nonEmptySchema,
    itemKey: nonEmptySchema,
    held: z.boolean(),
    change: changeSchema,
});

export const combineSummarySchema = z.object({
    phrasesAdded: countSchema,
    imagesAdded: countSchema,
    trimmed: z.array(z.object({ imageId: nonEmptySchema, title: nonEmptySchema })),
});

export const syncNoticeSchema = z.discriminatedUnion('kind', [
    z.object({ id: nonEmptySchema, at: z.number(), kind: z.literal('refused'), count: z.int().check(z.gte(1)) }),
    z.object({
        id: nonEmptySchema,
        at: z.number(),
        kind: z.literal('trimmed'),
        titles: z.array(nonEmptySchema).check(z.minLength(1)),
    }),
]);

export const stagedCombineSchema = z.object({
    accountId: nonEmptySchema,
    cursor: countSchema,
    phrases: z.array(phraseRecordSchema),
    images: z.array(imageRecordSchema),
    polygons: z.array(polygonRecordSchema),
    entries: z.array(outboxEntrySchema),
    summary: combineSummarySchema,
});

const hiddenCopySchema = z.object({
    owner: nonEmptySchema,
    cursor: countSchema,
    lastSuccessAt: z.nullable(z.number()),
    quotaNoticeShown: z.boolean(),
    history: z.nullable(z.string()),
    annotations: z.nullable(z.string()),
});

export const syncMetaSchema = z.object({
    version: z.literal(1),
    owner: z.nullable(nonEmptySchema),
    cursor: countSchema,
    phase: z.enum(['ready', 'combining']),
    staged: z.optional(stagedCombineSchema),
    status: syncPhaseSchema,
    lastSuccessAt: z.nullable(z.number()),
    quotaNoticeShown: z.boolean(),
    hidden: z.optional(hiddenCopySchema),
});
