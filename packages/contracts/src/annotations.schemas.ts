import * as z from 'zod/mini';

import { MAX_IMAGE_TITLE_LENGTH, MAX_POLYGON_VERTICES, MIN_POLYGON_VERTICES } from './limits.js';

/**
 * What lives under the annotations storage key (polygon-editor plan
 * § Persisted shape), and the item shapes the sync wire format is built from
 * (sync plan § Wire schemas). Plain objects: unknown fields are stripped, so
 * what loads is exactly the model — down to the `readonly` arrays, so the
 * output type is the model's. An entry that fails becomes `null` and is
 * dropped on its own; an envelope that fails — another version, not an
 * object — is dropped as a whole (FR-017). `zod/mini`: it tree-shakes.
 *
 * `title` and `changedAt` came with sync (FR-006, FR-007); both are optional,
 * so data saved before them still loads and `version` stays 1 (FR-026).
 */
export const vertexSchema = z.object({ x: z.number(), y: z.number() });

/** Names of `Object.prototype`: as entity keys they would rewire the entity map instead of adding to it (review). */
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** An identity that is safe as an entity key: non-empty and not an object-prototype name. */
export const entityIdSchema = z.string().check(
    z.minLength(1),
    z.refine(id => !RESERVED_KEYS.has(id)),
);

/** The search result's title of an annotated image, named in the sync messages (FR-007). */
export const imageTitleSchema = z.string().check(z.minLength(1), z.maxLength(MAX_IMAGE_TITLE_LENGTH));

export const persistedImageSchema = z.object({
    id: entityIdSchema,
    // At least one pixel: a near-zero frame would make the display scale infinite (review).
    frameWidth: z.number().check(z.gte(1)),
    frameHeight: z.number().check(z.gte(1)),
    title: z.optional(imageTitleSchema),
});

export const persistedPolygonSchema = z.object({
    id: entityIdSchema,
    imageId: entityIdSchema,
    vertices: z.readonly(
        z.array(vertexSchema).check(z.minLength(MIN_POLYGON_VERTICES), z.maxLength(MAX_POLYGON_VERTICES)),
    ),
    rotation: z.number(),
    colorIndex: z.int().check(z.nonnegative()),
    order: z.int().check(z.nonnegative()),
    createdAt: z.number(),
    /** The last time the polygon was closed, moved or rotated; read as `createdAt` when absent (FR-006). */
    changedAt: z.optional(z.number()),
});

export const persistedAnnotationsSchema = z.object({
    version: z.literal(1),
    images: z.readonly(z.array(z.catch(z.nullable(persistedImageSchema), null))),
    polygons: z.readonly(z.array(z.catch(z.nullable(persistedPolygonSchema), null))),
});

export type PersistedImage = z.infer<typeof persistedImageSchema>;
export type PersistedPolygon = z.infer<typeof persistedPolygonSchema>;
export type PersistedAnnotations = z.infer<typeof persistedAnnotationsSchema>;
