import { z } from 'zod';

/**
 * What the app relies on in a NASA Image Library search answer (ADR-0003,
 * plan § API contract). Loose objects: unknown fields pass through. The
 * envelope is validated strictly; items are validated one by one in the
 * mapper so a single malformed item never fails a whole batch.
 */
export const nasaLinkSchema = z.looseObject({
    href: z.string(),
    rel: z.string().optional(),
    render: z.string().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
});

export const nasaItemDataSchema = z.looseObject({
    nasa_id: z.string().min(1),
    title: z.string(),
    date_created: z.string(),
    center: z.string().optional(),
});

export const nasaItemSchema = z.looseObject({
    data: z.array(nasaItemDataSchema),
    links: z.array(nasaLinkSchema).optional(),
});

export const nasaSearchResponseSchema = z.looseObject({
    collection: z.looseObject({
        metadata: z.looseObject({ total_hits: z.number().int().nonnegative() }),
        items: z.array(z.unknown()),
    }),
});

export type NasaLink = z.infer<typeof nasaLinkSchema>;
export type NasaItem = z.infer<typeof nasaItemSchema>;
export type NasaSearchResponse = z.infer<typeof nasaSearchResponseSchema>;
