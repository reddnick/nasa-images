import { createFeatureSelector, createSelector, MemoizedSelector } from '@ngrx/store';

import { AnnotatedImageItem, ImagesPanelView, Lookup, UNTITLED_IMAGE } from '../data/annotated-images.models';
import { AnnotatedImage, Polygon } from '../data/annotation.models';
import { AnnotationsSnapshot } from '../data/annotations-storage';
import { toImageTitle } from '../data/image-title';

import { ViewerImageSource } from './annotations.actions';
import {
    ANNOTATIONS_FEATURE_KEY,
    AnnotationsState,
    imagesAdapter,
    polygonsAdapter,
    withRemote,
} from './annotations.reducer';

export const selectAnnotationsState = createFeatureSelector<AnnotationsState>(ANNOTATIONS_FEATURE_KEY);

const images = imagesAdapter.getSelectors();
const polygons = polygonsAdapter.getSelectors();

const selectImagesState = createSelector(selectAnnotationsState, state => state.images);
const selectPolygonsState = createSelector(selectAnnotationsState, state => state.polygons);
const selectAllPolygons = createSelector(selectPolygonsState, polygons.selectAll);

/** Every known image by id (annotated-images D2: whether one already has a title). */
export const selectImageEntities = createSelector(selectImagesState, state => state.entities);

export const selectAnnotationsHydrated = createSelector(selectAnnotationsState, state => state.hydrated);

/** Sync FR-010: a gesture is under way on the canvas; records from elsewhere wait for its end. */
export const selectGestureActive = createSelector(selectAnnotationsState, state => state.gestureActive);

/** PWA FR-015 (QA 2026-12-06 SPEC-GAP, owner: "Waits until the viewer is closed"): the viewer is open. */
export const selectViewerOpen = createSelector(selectAnnotationsState, state => state.isViewerOpen);

/** The frame of one image, or `null` while it is not known (FR-002, FR-023). Create once per viewer. */
export function selectImage(imageId: string): MemoizedSelector<object, AnnotatedImage | null> {
    return createSelector(selectImagesState, state => state.entities[imageId] ?? null);
}

/**
 * FR-014, FR-015: one image's polygons, bottom to top. Create once per viewer; memoised on the collection.
 * Two devices may give two new polygons the same place in the stack (sync FR-011): the earlier created is
 * below, then the smaller id, so every device draws them alike.
 */
export function selectPolygonsForImage(imageId: string): MemoizedSelector<object, readonly Polygon[]> {
    return createSelector(selectAllPolygons, (all): readonly Polygon[] =>
        all.filter(polygon => polygon.imageId === imageId).sort(byStackPlace),
    );
}

function byStackPlace(a: Polygon, b: Polygon): number {
    if (a.order !== b.order) return a.order - b.order;
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
}

/** FR-011, FR-029: how many polygons one image holds. */
export function selectPolygonCount(imageId: string): MemoizedSelector<object, number> {
    return createSelector(selectPolygonsForImage(imageId), list => list.length);
}

/** FR-016: everything the page shows — what sync compares to find this device's changes. */
export const selectPersistable = createSelector(
    selectImagesState,
    selectAllPolygons,
    (imageState, all): AnnotationsSnapshot => ({ images: images.selectAll(imageState), polygons: all }),
);

/**
 * FR-016, sync FR-010 (changed 2026-12-04): everything the storage keeps — what the page shows, with the
 * records from the account this tab holds back from its display, so the other tabs see them at once.
 */
export const selectStoredAnnotations = createSelector(selectAnnotationsState, (state): AnnotationsSnapshot => {
    const stored = state.heldRemote === null ? state : withRemote(state, state.heldRemote);
    return { images: images.selectAll(stored.images), polygons: polygons.selectAll(stored.polygons) };
});

/** PWA FR-006, FR-012: the open viewer's picture source for `imageId`; `null` while pending. Create once per viewer. */
export function selectViewerImage(imageId: string): MemoizedSelector<object, ViewerImageSource | null> {
    return createSelector(selectAnnotationsState, state =>
        state.viewerImage?.imageId === imageId ? state.viewerImage.source : null,
    );
}

/** Annotated-images D3: what the library said about each image looked up this session. */
export const selectLookups = createSelector(selectAnnotationsState, state => state.lookups);
const selectImagesPanel = createSelector(selectAnnotationsState, state => state.imagesPanel);
const selectSavedOfflineIds = createSelector(selectImagesPanel, panel => panel.savedOfflineIds);

/** Annotated-images FR-004: the images panel is open. */
export const selectImagesPanelOpen = createSelector(selectImagesPanel, panel => panel.isOpen);

/** Annotated-images FR-019: the device is offline and the panel knows which images are saved on it. */
export const selectImagesPanelOffline = createSelector(selectSavedOfflineIds, ids => ids !== null);

/** Annotated-images FR-007, D3: what the library said about one image this session, if it was asked. */
export function selectLookup(imageId: string): MemoizedSelector<object, Lookup | null> {
    return createSelector(selectLookups, lookups => lookups[imageId] ?? null);
}

/**
 * SC-003: an item whose fields did not change keeps its object, so a lookup answered for one image while
 * the list scrolls re-renders that item only, not every item on screen.
 */
let previousItems = new Map<string, AnnotatedImageItem>();

/**
 * Annotated-images FR-006–FR-008, FR-017, FR-019: every image the page shows with at least one polygon,
 * the one changed most recently first — its time is its current polygons' latest `changedAt`, so deleting
 * a polygon never moves an image up — then by title, A to Z. Memoised on the collections it reads.
 */
export const selectAnnotatedImageItems = createSelector(
    selectImagesState,
    selectAllPolygons,
    selectLookups,
    selectSavedOfflineIds,
    (imageState, all, lookups, savedIds): readonly AnnotatedImageItem[] => {
        const groups = new Map<string, { count: number; changedAt: number }>();
        for (const polygon of all) {
            const group = groups.get(polygon.imageId);
            if (group) {
                group.count += 1;
                group.changedAt = Math.max(group.changedAt, polygon.changedAt);
            } else {
                groups.set(polygon.imageId, { count: 1, changedAt: polygon.changedAt });
            }
        }
        const saved = savedIds === null ? null : new Set(savedIds);
        const items: AnnotatedImageItem[] = [];
        const next = new Map<string, AnnotatedImageItem>();
        for (const [id, { count, changedAt }] of groups) {
            const lookup = lookups[id];
            const found = lookup?.status === 'found' ? lookup.result : null;
            const item = sameAsBefore({
                id,
                title:
                    imageState.entities[id]?.title ??
                    (found === null ? undefined : toImageTitle(found.title)) ??
                    UNTITLED_IMAGE,
                polygonCount: count,
                changedAt,
                thumbnailUrl: found?.thumbnailUrl ?? null,
                needsConnection: saved !== null && !saved.has(id),
            });
            next.set(id, item);
            items.push(item);
        }
        previousItems = next;
        return items.sort(byRecentChange);
    },
);

function sameAsBefore(item: AnnotatedImageItem): AnnotatedImageItem {
    const before = previousItems.get(item.id);
    return before !== undefined &&
        before.title === item.title &&
        before.polygonCount === item.polygonCount &&
        before.changedAt === item.changedAt &&
        before.thumbnailUrl === item.thumbnailUrl &&
        before.needsConnection === item.needsConnection
        ? before
        : item;
}

function byRecentChange(a: AnnotatedImageItem, b: AnnotatedImageItem): number {
    if (a.changedAt !== b.changedAt) return b.changedAt - a.changedAt;
    const byTitle = a.title.localeCompare(b.title, 'en');
    if (byTitle !== 0) return byTitle;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
}

/** Annotated-images FR-021: how many images are listed. */
export const selectAnnotatedImageCount = createSelector(selectAnnotatedImageItems, items => items.length);

/**
 * Annotated-images FR-009: loading until the device's polygons — and, signed in, the account's session
 * (the device copy gate holds hydration) — are known; never "empty" before that.
 */
export const selectImagesPanelView = createSelector(
    selectAnnotationsHydrated,
    selectAnnotatedImageItems,
    (hydrated, items): ImagesPanelView => {
        if (!hydrated) return { status: 'loading' };
        return items.length === 0 ? { status: 'empty' } : { status: 'ready', items };
    },
);
