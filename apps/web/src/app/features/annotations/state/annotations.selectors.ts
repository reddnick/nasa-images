import { createFeatureSelector, createSelector, MemoizedSelector } from '@ngrx/store';

import { AnnotatedImage, Polygon } from '../data/annotation.models';
import { AnnotationsSnapshot } from '../data/annotations-storage';

import { ANNOTATIONS_FEATURE_KEY, AnnotationsState, imagesAdapter, polygonsAdapter } from './annotations.reducer';

export const selectAnnotationsState = createFeatureSelector<AnnotationsState>(ANNOTATIONS_FEATURE_KEY);

const images = imagesAdapter.getSelectors();
const polygons = polygonsAdapter.getSelectors();

const selectImagesState = createSelector(selectAnnotationsState, state => state.images);
const selectPolygonsState = createSelector(selectAnnotationsState, state => state.polygons);
const selectAllPolygons = createSelector(selectPolygonsState, polygons.selectAll);

export const selectAnnotationsHydrated = createSelector(selectAnnotationsState, state => state.hydrated);

/** The frame of one image, or `null` while it is not known (FR-002, FR-023). Create once per viewer. */
export function selectImage(imageId: string): MemoizedSelector<object, AnnotatedImage | null> {
    return createSelector(selectImagesState, state => state.entities[imageId] ?? null);
}

/** FR-014, FR-015: one image's polygons, bottom to top. Create once per viewer; memoised on the collection. */
export function selectPolygonsForImage(imageId: string): MemoizedSelector<object, readonly Polygon[]> {
    return createSelector(selectAllPolygons, (all): readonly Polygon[] =>
        all.filter(polygon => polygon.imageId === imageId).sort((a, b) => a.order - b.order),
    );
}

/** FR-011, FR-029: how many polygons one image holds. */
export function selectPolygonCount(imageId: string): MemoizedSelector<object, number> {
    return createSelector(selectPolygonsForImage(imageId), list => list.length);
}

/** FR-016: everything the storage keeps. */
export const selectPersistable = createSelector(
    selectImagesState,
    selectAllPolygons,
    (imageState, all): AnnotationsSnapshot => ({ images: images.selectAll(imageState), polygons: all }),
);
