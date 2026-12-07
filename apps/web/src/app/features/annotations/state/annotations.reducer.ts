import { createEntityAdapter, EntityState } from '@ngrx/entity';
import { Action, ActionReducer, createReducer, on } from '@ngrx/store';

import { AnnotationsConfig, DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { Lookup } from '../data/annotated-images.models';
import { AnnotatedImage, MIN_POLYGON_VERTICES, Polygon } from '../data/annotation.models';
import { normaliseAngle } from '../data/geometry';
import { knownTitle } from '../data/image-title';

import { annotationsActions, RemoteAnnotations, ViewerImageSource } from './annotations.actions';

export const ANNOTATIONS_FEATURE_KEY = 'annotations';

export const imagesAdapter = createEntityAdapter<AnnotatedImage>({
    selectId: (image: AnnotatedImage) => image.id,
});

/** Draw order is per image and lives in `order`; selectors sort, the adapter keeps insertion. */
export const polygonsAdapter = createEntityAdapter<Polygon>({
    selectId: (polygon: Polygon) => polygon.id,
    sortComparer: false,
});

export interface AnnotationsState {
    readonly images: EntityState<AnnotatedImage>;
    readonly polygons: EntityState<Polygon>;
    /** Polygons wait for the restore from storage (FR-016). */
    readonly hydrated: boolean;
    /** A gesture is under way on the canvas: records from the account and other tabs wait (sync FR-010). */
    readonly gestureActive: boolean;
    /**
     * Sync FR-010 (changed 2026-12-04): records from the account stored but not shown yet — the storage
     * holds the collections with these applied (`selectStoredAnnotations`), so the other tabs are never held back.
     */
    readonly heldRemote: RemoteAnnotations | null;
    /** PWA FR-006, FR-012: the open viewer's picture source; `null` while it is being found. */
    readonly viewerImage: { readonly imageId: string; readonly source: ViewerImageSource } | null;
    /** PWA FR-015 (QA 2026-12-06 SPEC-GAP): the viewer is open — focused work an update waits for. */
    readonly isViewerOpen: boolean;
    /** Annotated-images D1, D3: what the library said about each image looked up this session. */
    readonly lookups: Readonly<Record<string, Lookup>>;
    readonly imagesPanel: ImagesPanelState;
}

/** Annotated-images plan «Data model» › `imagesPanel`. */
export interface ImagesPanelState {
    /** FR-004. */
    readonly isOpen: boolean;
    /** FR-019: offline, the ids of the images saved on the device; `null` online or not known yet. */
    readonly savedOfflineIds: readonly string[] | null;
    /** FR-007, FR-019 (QA 2026-12-07 BUG 1): offline, the saved thumbnails by image id (object URLs). */
    readonly savedOfflineThumbnails: Readonly<Record<string, string>>;
}

export const initialAnnotationsState: AnnotationsState = {
    images: imagesAdapter.getInitialState(),
    polygons: polygonsAdapter.getInitialState(),
    hydrated: false,
    gestureActive: false,
    heldRemote: null,
    viewerImage: null,
    isViewerOpen: false,
    lookups: {},
    imagesPanel: { isOpen: false, savedOfflineIds: null, savedOfflineThumbnails: {} },
};

/** Annotated-images FR-017: a new copy of the polygons keeps only the lookups of the images it holds. */
function lookupsOf(
    images: readonly AnnotatedImage[],
    lookups: Readonly<Record<string, Lookup>>,
): Record<string, Lookup> {
    const kept: Record<string, Lookup> = {};
    for (const { id } of images) {
        const lookup = lookups[id];
        if (lookup) kept[id] = lookup;
    }
    return kept;
}

/**
 * Sync FR-009, FR-011: as given — no cap, no stack rule; the account applied them. An image whose last
 * polygon a remote removal takes keeps its frame, as after `polygonRemoved` and `imageCleared`: the next
 * polygon drawn on it needs the frame, and an image without polygons is never sent (sync plan «Tracking»),
 * so keeping it costs one small entry on this device only.
 */
export function withRemote(
    state: AnnotationsState,
    { images, polygons, removedPolygonIds }: RemoteAnnotations,
): AnnotationsState {
    return {
        ...state,
        images: imagesAdapter.upsertMany([...images], state.images),
        polygons: polygonsAdapter.removeMany(
            [...removedPolygonIds],
            polygonsAdapter.upsertMany([...polygons], state.polygons),
        ),
    };
}

function polygonsOf(state: AnnotationsState, imageId: string): Polygon[] {
    const all: Polygon[] = [];
    for (const id of state.polygons.ids) {
        const polygon = state.polygons.entities[id];
        if (polygon?.imageId === imageId) all.push(polygon);
    }
    return all;
}

/** A reducer cannot inject; the limits arrive through this factory (plan § Reducer rules). */
export function createAnnotationsReducer(
    config: Pick<AnnotationsConfig, 'maxPolygonsPerImage' | 'maxVertices' | 'palette'>,
): ActionReducer<AnnotationsState, Action> {
    return createReducer<AnnotationsState>(
        initialAnnotationsState,

        on(annotationsActions.hydrated, (state, { images, polygons }): AnnotationsState => ({
            ...state,
            images: imagesAdapter.setAll([...images], state.images),
            polygons: polygonsAdapter.setAll([...polygons], state.polygons),
            hydrated: true,
            // A whole copy replaces what was held: a stored one already holds it, a new one is not its.
            heldRemote: null,
            lookups: lookupsOf(images, state.lookups),
        })),

        // Sync FR-009, FR-011: shown as given; what was held is shown with them (FR-010).
        on(annotationsActions.remoteApplied, (state, remote): AnnotationsState => ({
            ...withRemote(state, remote),
            heldRemote: null,
        })),
        on(annotationsActions.remoteHeld, (state, remote): AnnotationsState => ({ ...state, heldRemote: remote })),

        on(annotationsActions.gestureChanged, (state, { active }): AnnotationsState =>
            state.gestureActive === active ? state : { ...state, gestureActive: active },
        ),

        // A known frame is never overwritten by search-result dimensions; `frameMeasured` is the authority.
        // The title follows the search result (sync FR-007).
        on(annotationsActions.viewerImageResolved, (state, { imageId, source }): AnnotationsState => ({
            ...state,
            viewerImage: { imageId, source },
        })),
        on(annotationsActions.viewerRetried, (state): AnnotationsState => ({ ...state, viewerImage: null })),
        on(annotationsActions.viewerClosed, (state): AnnotationsState => ({ ...state, isViewerOpen: false })),
        on(annotationsActions.viewerOpened, (opened, { image }): AnnotationsState => {
            // PWA FR-006: a newly opened viewer's picture is pending until its source is found.
            const isUnchanged = opened.viewerImage === null && opened.isViewerOpen;
            const state: AnnotationsState = isUnchanged ? opened : { ...opened, viewerImage: null, isViewerOpen: true };
            const known = state.images.entities[image.id];
            if (known) {
                if (image.title === undefined || known.title === image.title) return state;
                const changes = { title: image.title };
                return { ...state, images: imagesAdapter.updateOne({ id: image.id, changes }, state.images) };
            }
            if (!('frameWidth' in image)) return state;
            return { ...state, images: imagesAdapter.addOne(image, state.images) };
        }),

        // FR-023, FR-024: a different natural size rescales the polygons so they stay over the same points.
        // A rescale is not the user's change: `changedAt` stays (sync FR-006).
        on(annotationsActions.frameMeasured, (state, { imageId, width, height, title }): AnnotationsState => {
            const known = state.images.entities[imageId];
            if (!known) {
                const added: AnnotatedImage = {
                    id: imageId,
                    frameWidth: width,
                    frameHeight: height,
                    ...(title === undefined ? {} : { title }),
                };
                return { ...state, images: imagesAdapter.addOne(added, state.images) };
            }
            // Annotated-images D2: a title from the library fills a known image's missing one, never replaces it.
            // QA 2026-12-07 BUG 2: a whitespace-only title counts as missing.
            const named = knownTitle(known.title) === undefined && title !== undefined ? { ...known, title } : known;
            if (known.frameWidth === width && known.frameHeight === height) {
                return named === known ? state : { ...state, images: imagesAdapter.upsertOne(named, state.images) };
            }
            const frame: AnnotatedImage = { ...named, frameWidth: width, frameHeight: height };
            const sx = width / known.frameWidth;
            const sy = height / known.frameHeight;
            const rescaled = polygonsOf(state, imageId).map(polygon => ({
                id: polygon.id,
                changes: { vertices: polygon.vertices.map(v => ({ x: v.x * sx, y: v.y * sy })) },
            }));
            return {
                ...state,
                images: imagesAdapter.upsertOne(frame, state.images),
                polygons: polygonsAdapter.updateMany(rescaled, state.polygons),
            };
        }),

        // FR-011: the editor guards first; the reducer is the last line.
        on(annotationsActions.polygonAdded, (state, { polygon }): AnnotationsState => {
            const siblings = polygonsOf(state, polygon.imageId);
            const vertexCount = polygon.vertices.length;
            if (siblings.length >= config.maxPolygonsPerImage) return state;
            if (vertexCount < MIN_POLYGON_VERTICES || vertexCount > config.maxVertices) return state;
            // FR-015: the newest is on top; FR-010: colours follow the stack, so a removal never repeats a neighbour's.
            const order = siblings.reduce((top, p) => Math.max(top, p.order + 1), 0);
            const added: Polygon = {
                ...polygon,
                rotation: 0,
                order,
                colorIndex: order % config.palette.length,
                changedAt: polygon.createdAt,
            };
            return { ...state, polygons: polygonsAdapter.addOne(added, state.polygons) };
        }),

        on(annotationsActions.polygonMoved, (state, { id, vertices, at }): AnnotationsState => {
            if (!state.polygons.entities[id]) return state;
            const changes = { vertices, changedAt: at };
            return { ...state, polygons: polygonsAdapter.updateOne({ id, changes }, state.polygons) };
        }),

        on(annotationsActions.polygonRotated, (state, { id, rotation, at }): AnnotationsState => {
            if (!state.polygons.entities[id]) return state;
            const changes = { rotation: normaliseAngle(rotation), changedAt: at };
            return { ...state, polygons: polygonsAdapter.updateOne({ id, changes }, state.polygons) };
        }),

        on(annotationsActions.polygonRemoved, (state, { id }): AnnotationsState => ({
            ...state,
            polygons: polygonsAdapter.removeOne(id, state.polygons),
        })),

        on(annotationsActions.imagesPanelToggled, (state, { open }): AnnotationsState =>
            state.imagesPanel.isOpen === open
                ? state
                : { ...state, imagesPanel: { ...state.imagesPanel, isOpen: open } },
        ),
        on(annotationsActions.imageLookupStarted, (state, { imageId }): AnnotationsState => ({
            ...state,
            lookups: { ...state.lookups, [imageId]: { status: 'loading' } },
        })),
        on(annotationsActions.imageLookedUp, (state, { imageId, result }): AnnotationsState => ({
            ...state,
            lookups: {
                ...state.lookups,
                [imageId]: result === null ? { status: 'missing' } : { status: 'found', result },
            },
        })),
        on(annotationsActions.imageLookupFailed, (state, { imageId, error }): AnnotationsState => ({
            ...state,
            lookups: { ...state.lookups, [imageId]: { status: 'failed', error } },
        })),
        on(annotationsActions.savedOfflineKnown, (state, { ids, thumbnails }): AnnotationsState =>
            ids === null && state.imagesPanel.savedOfflineIds === null
                ? state
                : {
                      ...state,
                      imagesPanel: {
                          ...state.imagesPanel,
                          savedOfflineIds: ids,
                          savedOfflineThumbnails: ids === null ? {} : thumbnails,
                      },
                  },
        ),

        // The frame stays: it is cheap and the next polygon of the image needs it.
        on(annotationsActions.imageCleared, (state, { imageId }): AnnotationsState => ({
            ...state,
            polygons: polygonsAdapter.removeMany(
                polygonsOf(state, imageId).map(p => p.id),
                state.polygons,
            ),
        })),
    );
}

export const annotationsReducer = createAnnotationsReducer(DEFAULT_ANNOTATIONS_CONFIG);
