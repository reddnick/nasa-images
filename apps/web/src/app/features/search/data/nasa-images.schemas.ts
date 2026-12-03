import * as z from 'zod/mini';

/**
 * What the app relies on in a NASA Image Library search answer (ADR-0003,
 * plan § API contract). Loose objects: unknown fields pass through. The
 * envelope is validated strictly; items are validated one by one in the
 * mapper so a single malformed item never fails a whole batch.
 *
 * `zod/mini` on purpose: the classic chainable build is ~490 kB raw for
 * these three schemas, the functional one tree-shakes to a few kB (T052).
 */
export const nasaLinkSchema = z.looseObject({
    href: z.string(),
    rel: z.optional(z.string()),
    render: z.optional(z.string()),
    width: z.optional(z.number()),
    height: z.optional(z.number()),
});

export const nasaItemDataSchema = z.looseObject({
    nasa_id: z.string().check(z.minLength(1)),
    title: z.string(),
    date_created: z.string(),
    center: z.optional(z.string()),
});

export const nasaItemSchema = z.looseObject({
    data: z.array(nasaItemDataSchema),
    links: z.optional(z.array(nasaLinkSchema)),
});

export const nasaSearchResponseSchema = z.looseObject({
    collection: z.looseObject({
        metadata: z.looseObject({ total_hits: z.int().check(z.nonnegative()) }),
        items: z.array(z.unknown()),
    }),
});

export type NasaLink = z.infer<typeof nasaLinkSchema>;
export type NasaItem = z.infer<typeof nasaItemSchema>;
export type NasaSearchResponse = z.infer<typeof nasaSearchResponseSchema>;
