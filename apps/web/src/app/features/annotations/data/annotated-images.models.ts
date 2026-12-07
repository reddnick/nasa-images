import { AppError } from '../../../core/error/app-error';
import { SearchResult } from '../../search';

/**
 * annotations/annotated-images plan «Data model»: what the library said about one image id (D1) —
 * asked, found, no longer there, or failed (tried again the next time the item is shown, D3).
 */
export type Lookup =
    | { readonly status: 'loading' }
    | { readonly status: 'found'; readonly result: SearchResult }
    | { readonly status: 'missing' }
    | { readonly status: 'failed'; readonly error: AppError };

/** FR-006–FR-008, FR-019: one annotated image as the panel lists it — derived, never stored. */
export interface AnnotatedImageItem {
    /** The image's NASA `nasa_id`. */
    readonly id: string;
    /** The stored title, else the library's, else "Untitled image" (FR-008). */
    readonly title: string;
    /** FR-007: its current polygons. */
    readonly polygonCount: number;
    /** FR-006: the latest `changedAt` of its current polygons, epoch ms. */
    readonly changedAt: number;
    /** FR-007: the library's thumbnail, `null` until looked up or when it has none. */
    readonly thumbnailUrl: string | null;
    /** FR-007, FR-019 (QA 2026-12-07 BUG 1): offline, its thumbnail saved on the device, as an object URL. */
    readonly savedThumbnail: string | null;
    /** FR-019: offline, and its larger image is not saved on the device. */
    readonly needsConnection: boolean;
}

/** FR-009: exactly one of the panel's states. */
export type ImagesPanelView =
    | { readonly status: 'loading' }
    | { readonly status: 'empty' }
    | { readonly status: 'ready'; readonly items: readonly AnnotatedImageItem[] };

/** FR-008: the title of an image whose title is not known. */
export const UNTITLED_IMAGE = 'Untitled image';

/** FR-021: the images panel's element id, which the images control's `aria-controls` names. */
export const ANNOTATED_IMAGES_PANEL_ID = 'annotated-images-panel';
