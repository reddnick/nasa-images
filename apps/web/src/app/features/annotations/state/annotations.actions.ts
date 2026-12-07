import { createActionGroup, emptyProps, props } from '@ngrx/store';

import { AppError } from '../../../core/error/app-error';
import { SearchImage, SearchResult } from '../../search';
import { AnnotatedImage, Polygon, Vertex } from '../data/annotation.models';

/** A polygon as the editor closes it; the reducer gives it its rotation, colour and place in the stack. */
export interface NewPolygon {
    readonly id: string;
    readonly imageId: string;
    readonly vertices: readonly Vertex[];
    readonly createdAt: number;
}

/** Sync FR-009, FR-011: records from the account, as the stores take them. */
export interface RemoteAnnotations {
    readonly images: readonly AnnotatedImage[];
    readonly polygons: readonly Polygon[];
    readonly removedPolygonIds: readonly string[];
}

/**
 * PWA FR-006, FR-012: where the viewer's picture comes from — the network (the search result's URL, as
 * before), a saved copy shown through an object URL, or nowhere while offline. Annotated-images FR-012,
 * FR-016: a viewer opened from the images panel takes its network picture from the library lookup
 * (`image`); without one it has none, and shows its error.
 */
export type ViewerImageSource =
    | { readonly kind: 'network'; readonly image?: SearchImage }
    | { readonly kind: 'saved'; readonly src: string }
    | { readonly kind: 'unavailable' };

/** Events of the polygon editor (ADR-0002, polygon-editor plan § Actions) — one per finished gesture. */
export const annotationsActions = createActionGroup({
    source: 'Annotations',
    events: {
        /** Restored from the browser profile (FR-016, FR-017). */
        Hydrated: props<{ images: readonly AnnotatedImage[]; polygons: readonly Polygon[] }>(),
        /**
         * The viewer opened an image; its frame is known when the search result had dimensions (FR-001,
         * FR-002), and its title is the search result's (sync FR-007).
         */
        'Viewer Opened': props<{
            image: AnnotatedImage | { readonly id: string; readonly title?: string };
            /** Annotated-images FR-012: opened from the images panel, so its picture comes from a lookup. */
            isFromPanel?: boolean;
        }>(),
        /** PWA FR-015 (QA 2026-12-06 SPEC-GAP): the viewer closed — an update waiting for it may go ahead. */
        'Viewer Closed': emptyProps(),
        /**
         * The picture loaded and its natural size is the authority for the frame (FR-002, FR-023, FR-024);
         * `title` names an image first known here (sync FR-007).
         */
        'Frame Measured': props<{ imageId: string; width: number; height: number; title?: string }>(),
        /** A polygon was closed (FR-007, FR-013). */
        'Polygon Added': props<{ polygon: NewPolygon }>(),
        /** A drag ended (FR-018, FR-019) at `at`, epoch ms (sync FR-006). */
        'Polygon Moved': props<{ id: string; vertices: readonly Vertex[]; at: number }>(),
        /** A rotation ended (FR-020) at `at`, epoch ms (sync FR-006). */
        'Polygon Rotated': props<{ id: string; rotation: number; at: number }>(),
        /** The selected polygon was deleted (FR-027). */
        'Polygon Removed': props<{ id: string }>(),
        /** The user asked to remove every polygon of an image; the confirmClear effect asks first (FR-027). */
        'Clear Requested': props<{ imageId: string }>(),
        /** Every polygon of one image was removed, after a confirmation (FR-027). */
        'Image Cleared': props<{ imageId: string }>(),
        /**
         * Sync FR-009, FR-011: records from the account, applied as given — the account already applied
         * the limits. Persisted like a gesture, never tracked as a change of this device.
         */
        'Remote Applied': props<RemoteAnnotations>(),
        /**
         * Sync FR-010 (changed 2026-12-04): records from the account that this tab does not show yet — the
         * user is in the middle of something — but stores at once, so the other tabs show them. Each
         * replaces the last; `remoteApplied` shows them and ends the hold. Never tracked.
         */
        'Remote Held': props<RemoteAnnotations>(),
        /**
         * Sync FR-010: a gesture on the canvas (a draft, a drag, a rotation, a nudge) started or ended;
         * the end is dispatched before the gesture's fact, so held records land first.
         */
        'Gesture Changed': props<{ active: boolean }>(),
        /** PWA FR-006, FR-012: the viewer's picture source is known. */
        'Viewer Image Resolved': props<{ imageId: string; source: ViewerImageSource }>(),
        /** PWA FR-011: the viewer's picture loaded from the network; `url` is the search result's, without a retry query. */
        'Image Loaded': props<{ resultId: string; url: string }>(),
        /** PWA User Story 2 scenario 5: "Try again" on the viewer's picture. */
        'Viewer Retried': props<{ imageId: string }>(),
        /** Annotated-images FR-004: the images panel was opened or closed. */
        'Images Panel Toggled': props<{ open: boolean }>(),
        /** Annotated-images FR-010 (D3): the panel's items near the visible part, top to bottom. */
        'Images Visible': props<{ ids: readonly string[] }>(),
        /** Annotated-images D1, D3: the library is being asked for one image. */
        'Image Lookup Started': props<{ imageId: string }>(),
        /** Annotated-images FR-007, FR-008, FR-016: the library's item for the image, `null` when it has none. */
        'Image Looked Up': props<{ imageId: string; result: SearchResult | null }>(),
        /** Annotated-images D3: the lookup failed; it is tried again the next time the item is shown. */
        'Image Lookup Failed': props<{ imageId: string; error: AppError }>(),
        /** Annotated-images FR-012, FR-013: an image was chosen in the panel — the viewer opens, no search. */
        'Annotated Image Chosen': props<{ imageId: string }>(),
        /**
         * Annotated-images FR-019: offline, the images saved on the device (`null` online again) and the saved
         * thumbnails of the annotated images, by image id, as object URLs (QA 2026-12-07 BUG 1; `{}` online).
         */
        'Saved Offline Known': props<{
            ids: readonly string[] | null;
            thumbnails: Readonly<Record<string, string>>;
        }>(),
    },
});
