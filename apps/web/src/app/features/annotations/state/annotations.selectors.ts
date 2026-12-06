import { createFeatureSelector, createSelector, MemoizedSelector } from '@ngrx/store';

import { AnnotatedImage, Polygon } from '../data/annotation.models';
import { AnnotationsSnapshot } from '../data/annotations-storage';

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
