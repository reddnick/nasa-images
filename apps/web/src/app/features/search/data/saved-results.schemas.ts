import * as z from 'zod/mini';

/**
 * The saved first batch of a phrase as it sits in the Offline Store (docs/specs/platform/pwa/plan.md
 * «Data model»): the `SearchBatch` shape without its page, which is always 1. Checked on every read —
 * an older or broken copy is removed, never shown (FR-017).
 */
const savedImageSchema = z.object({
    url: z.string(),
    width: z.nullable(z.number()),
    height: z.nullable(z.number()),
    aspect: z.nullable(z.number()),
});

const savedResultSchema = z.object({
    id: z.string().check(z.minLength(1)),
    title: z.string(),
    dateCreated: z.string(),
    center: z.nullable(z.string()),
    thumbnailUrl: z.nullable(z.string()),
    image: z.nullable(savedImageSchema),
});

export const savedResultsSchema = z.object({
    phrase: z.string(),
    total: z.number().check(z.int(), z.nonnegative()),
    results: z.array(savedResultSchema),
});
