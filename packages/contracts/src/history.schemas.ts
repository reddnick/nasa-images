import * as z from 'zod/mini';

/**
 * The persisted shape of the query history (query-history plan § Persisted
 * shape), key `nasa-search.history.v1`, and the phrase shape the sync wire
 * format is built from (sync plan § Wire schemas). The envelope is strict;
 * each entry is checked on its own and an invalid one becomes `null`, so one
 * bad record never wipes the history (FR-022). `words` is not persisted — it
 * is derived. Unknown keys are stripped (`z.object`), so a tampered or newer
 * record never carries extra fields into the store.
 */
export const rememberedQueryDtoSchema = z.object({
    phrase: z.string().check(z.minLength(2), z.maxLength(100)),
    firstUsedAt: z.number(),
    lastUsedAt: z.number(),
    useCount: z.number().check(z.minimum(1)),
    openCount: z.number().check(z.nonnegative()),
    lastMatchCount: z.number().check(z.nonnegative()),
});

export const persistedHistorySchema = z.object({
    version: z.literal(1),
    entries: z.array(z.catch(z.nullable(rememberedQueryDtoSchema), null)),
});

export type RememberedQueryDto = z.infer<typeof rememberedQueryDtoSchema>;
export type PersistedHistory = z.infer<typeof persistedHistorySchema>;
