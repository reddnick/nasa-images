import { InjectionToken } from '@angular/core';

/**
 * The numbers of the images panel (docs/specs/annotations/annotated-images,
 * plan «Configuration»), so tests can shrink them. The lookups reuse the
 * search's cache lifetime and retry delays (`SEARCH_CONFIG`).
 */
export interface AnnotatedImagesConfig {
    /** FR-010 (D3): library lookups running at once. */
    readonly lookupConcurrency: number;
    /** FR-010: one item's fixed height in CSS px — the virtual list's step. */
    readonly itemHeightPx: number;
    /** FR-010: items rendered beyond the visible part on each side, so a short scroll shows no gap. */
    readonly overscanItems: number;
    /** FR-010, SC-003: the list rests this long before its visible items are looked up — none mid-scroll. */
    readonly lookupPauseMs: number;
    /** Review MEDIUM 5: a lookup still unanswered after this long (retries included) has failed. */
    readonly lookupTimeoutMs: number;
}

export const DEFAULT_ANNOTATED_IMAGES_CONFIG: AnnotatedImagesConfig = {
    lookupConcurrency: 4,
    itemHeightPx: 72,
    overscanItems: 5,
    lookupPauseMs: 150,
    lookupTimeoutMs: 15_000,
};

export const ANNOTATED_IMAGES_CONFIG = new InjectionToken<AnnotatedImagesConfig>('ANNOTATED_IMAGES_CONFIG', {
    providedIn: 'root',
    factory: () => DEFAULT_ANNOTATED_IMAGES_CONFIG,
});
