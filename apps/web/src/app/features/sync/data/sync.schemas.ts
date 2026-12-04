// The sync wire format lives in @nasa-search/contracts, shared with the API's
// sync module (sync plan «Open questions» 1, answer A). The sync domain
// reaches it only through this file (apps/web/CLAUDE.md).
import { pullResultSchema, pushResultSchema } from '@nasa-search/contracts';
import * as z from 'zod/mini';

export {
    changeSchema,
    imageRecordSchema,
    phraseRecordSchema,
    polygonRecordSchema,
    pullResultSchema,
    pushResultSchema,
    syncRecordSchema,
} from '@nasa-search/contracts';
export type {
    ChangeResult,
    ImageRecord,
    PhraseRecord,
    PolygonRecord,
    PullResult,
    PushResult,
    SyncQuota,
    SyncRecord,
    WireChange,
} from '@nasa-search/contracts';

/**
 * `{ data }` around both answers. The envelope may grow (`z.object` strips);
 * `data` is strict, so a device never drops a field it cannot read and writes
 * the item back without it (FR-026).
 */
export const pushEnvelopeSchema = z.object({ data: pushResultSchema });
export const pullEnvelopeSchema = z.object({ data: pullResultSchema });
