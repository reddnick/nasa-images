// The query history's persisted shape lives in @nasa-search/contracts, shared
// with the API's sync module (sync plan «Open questions» 1, answer A). The
// search domain reaches it only through this file (apps/web/CLAUDE.md).
export { persistedHistorySchema, rememberedQueryDtoSchema } from '@nasa-search/contracts';
export type { PersistedHistory, RememberedQueryDto } from '@nasa-search/contracts';
