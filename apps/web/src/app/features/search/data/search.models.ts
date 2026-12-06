/** A sized image of the library, as the viewer needs it (FR-023). Dimensions are null when the source did not say. */
export interface SearchImage {
    readonly url: string;
    /** The pixel size of `url` itself — the editor's frame before the picture loads; null when its link has none. */
    readonly width: number | null;
    readonly height: number | null;
    /**
     * Width ÷ height of the picture: from `url`'s own link, else from any other link of the item that has
     * dimensions (often only the preview does); null when no link says. Reserves the viewer's area (FR-002).
     */
    readonly aspect: number | null;
}

/** One row of the result list (FR-022) — the app's model, never the NASA DTO. */
export interface SearchResult {
    /** NASA `nasa_id`; the entity key and the identity of an image for annotations. */
    readonly id: string;
    readonly title: string;
    /** ISO 8601 as the source sends it; formatted at render time. */
    readonly dateCreated: string;
    readonly center: string | null;
    /** `null` when the source has no preview — the row shows a placeholder (FR-016). */
    readonly thumbnailUrl: string | null;
    /** The best variant for the viewer by a fixed preference, or `null` (ADR-0003). */
    readonly image: SearchImage | null;
}

/** One page of results for one phrase (FR-008). */
export interface SearchBatch {
    readonly phrase: string;
    /** 1-based page number as requested from the source. */
    readonly page: number;
    /** `total_hits` — the number of matches, not of loaded rows. */
    readonly total: number;
    readonly results: readonly SearchResult[];
}

/** A batch and when it was fetched — epoch ms (PWA FR-007). */
export interface FetchedBatch {
    readonly batch: SearchBatch;
    readonly fetchedAt: number;
}
