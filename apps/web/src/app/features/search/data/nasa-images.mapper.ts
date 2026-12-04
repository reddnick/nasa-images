import { NasaItem, nasaItemSchema, NasaLink, NasaSearchResponse } from './nasa-images.schemas';
import { SearchBatch, SearchImage, SearchResult } from './search.models';

/** Only this host may serve pixels into the app (plan § Edge cases & security). */
const ASSET_HOST = 'https://images-assets.nasa.gov/';

/** FR-023: the viewer wants a mid-sized picture; `orig` can exceed 8 000 px and is the last resort (ADR-0003). */
const VARIANT_PREFERENCE: readonly string[] = ['medium', 'large', 'small', 'orig'];

export interface MappedBatch {
    readonly batch: SearchBatch;
    /** Items the app could not read — never fatal, but never silent either (the API logs the count). */
    readonly dropped: number;
}

/** One page of NASA results → the app's batch. Malformed items are dropped and counted. */
export function toSearchBatch(response: NasaSearchResponse, phrase: string, page: number): MappedBatch {
    const results: SearchResult[] = [];
    let dropped = 0;
    for (const raw of response.collection.items) {
        const parsed = nasaItemSchema.safeParse(raw);
        const result = parsed.success ? toSearchResult(parsed.data) : null;
        if (result) results.push(result);
        else dropped += 1;
    }
    return { batch: { phrase, page, total: response.collection.metadata.total_hits, results }, dropped };
}

/** One NASA item → one row, or `null` when it carries no data entry. */
export function toSearchResult(item: NasaItem): SearchResult | null {
    const data = item.data[0];
    if (!data) return null;
    const links = item.links ?? [];
    return {
        id: data.nasa_id,
        title: data.title,
        dateCreated: data.date_created,
        center: data.center ?? null,
        thumbnailUrl: pickThumbnail(links),
        image: pickImage(links),
    };
}

function pickThumbnail(links: readonly NasaLink[]): string | null {
    const preview = links.find(link => link.rel === 'preview') ?? links.find(link => variantOf(link.href) === 'thumb');
    return preview ? safeAssetUrl(preview.href) : null;
}

function pickImage(links: readonly NasaLink[]): SearchImage | null {
    for (const variant of VARIANT_PREFERENCE) {
        const link = links.find(candidate => variantOf(candidate.href) === variant);
        if (!link) continue;
        const url = safeAssetUrl(link.href);
        if (!url) continue;
        const width = dimension(link.width);
        const height = dimension(link.height);
        const aspect = width && height ? width / height : aspectOfLargest(links);
        return { url, width, height, aspect };
    }
    return null;
}

/**
 * FR-002 (changed 2026-12-03): every variant is the same picture scaled, so any sized link gives its
 * proportions — about 2 in 400 items size only the preview. The largest one rounds the least.
 */
function aspectOfLargest(links: readonly NasaLink[]): number | null {
    let best: { readonly area: number; readonly aspect: number } | null = null;
    for (const link of links) {
        const width = dimension(link.width);
        const height = dimension(link.height);
        if (!width || !height) continue;
        const area = width * height;
        if (!best || area > best.area) best = { area, aspect: width / height };
    }
    return best?.aspect ?? null;
}

/** `…/PIA12235~medium.jpg` → `medium`. */
function variantOf(href: string): string | null {
    const match = /~([a-z]+)\.[a-z0-9]+$/i.exec(href);
    return match?.[1]?.toLowerCase() ?? null;
}

function dimension(value: number | undefined): number | null {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** Encodes spaces and the like (6 of 100 sampled hrefs have them) without double-encoding; rejects foreign hosts. */
function safeAssetUrl(href: string): string | null {
    if (!href.startsWith(ASSET_HOST)) return null;
    try {
        return encodeURI(decodeURI(href));
    } catch {
        return null;
    }
}
