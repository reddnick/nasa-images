import * as z from 'zod/mini';

import { DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';

import { MIN_POLYGON_VERTICES } from './annotation.models';

/**
 * What lives under `ANNOTATIONS_CONFIG.storageKey` (plan § Persisted shape).
 * Plain objects: unknown fields are stripped, so what loads is exactly the
 * model — down to the `readonly` arrays, so the output type is the model's.
 * An entry that fails becomes `null` and is dropped on its own; an envelope
 * that fails — another version, not an object — is dropped as a whole
 * (FR-017). `zod/mini` as in the search schemas: it tree-shakes.
 */
export const vertexSchema = z.object({ x: z.number(), y: z.number() });

/** Names of `Object.prototype`: as entity keys they would rewire the entity map instead of adding to it (review). */
const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** An identity that is safe as an entity key: non-empty and not an object-prototype name. */
const entityId = z.string().check(
    z.minLength(1),
    z.refine(id => !RESERVED_KEYS.has(id)),
);

export const persistedImageSchema = z.object({
    id: entityId,
    // At least one pixel: a near-zero frame would make the display scale infinite (review).
    frameWidth: z.number().check(z.gte(1)),
    frameHeight: z.number().check(z.gte(1)),
});

export const persistedPolygonSchema = z.object({
    id: entityId,
    imageId: entityId,
    vertices: z.readonly(
        z
            .array(vertexSchema)
            .check(z.minLength(MIN_POLYGON_VERTICES), z.maxLength(DEFAULT_ANNOTATIONS_CONFIG.maxVertices)),
    ),
    rotation: z.number(),
    colorIndex: z.int().check(z.nonnegative()),
    order: z.int().check(z.nonnegative()),
    createdAt: z.number(),
});

export const persistedAnnotationsSchema = z.object({
    version: z.literal(1),
    images: z.readonly(z.array(z.catch(z.nullable(persistedImageSchema), null))),
    polygons: z.readonly(z.array(z.catch(z.nullable(persistedPolygonSchema), null))),
});

export type PersistedAnnotations = z.infer<typeof persistedAnnotationsSchema>;
