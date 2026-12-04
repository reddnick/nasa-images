// The request shapes of the sync routes — the shared wire schemas, not copies
// (plan § Wire schemas, «Open questions» 1). They are Standard Schemas, so
// `@Body({ schema })` / `@Query({ schema })` validate them natively and
// Swagger documents them.
//
// Entity ids (image, polygon) have no maximum length: the tier 1 persisted
// shapes set none, and a limit only on the wire would make a device's own
// valid data fail its whole push. The 512 kB body limit bounds them (T401).
export {
    type ChangeResult,
    type ImageRecord,
    type PhraseRecord,
    type PolygonRecord,
    pullQuerySchema,
    type PullQuery,
    type PullResult,
    pushChangesSchema,
    type PushChanges,
    type PushResult,
    type SyncQuota,
    type SyncRecord,
    type WireChange,
} from '@nasa-search/contracts';
