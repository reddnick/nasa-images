// The polygons' persisted shape lives in @nasa-search/contracts, shared with
// the API's sync module (sync plan «Open questions» 1, answer A). The
// annotations domain reaches it only through this file (apps/web/CLAUDE.md).
export {
    MAX_IMAGE_TITLE_LENGTH,
    MIN_POLYGON_VERTICES,
    persistedAnnotationsSchema,
    persistedImageSchema,
    persistedPolygonSchema,
    vertexSchema,
} from '@nasa-search/contracts';
export type { PersistedAnnotations } from '@nasa-search/contracts';
