import { inject, Injectable } from '@angular/core';

import { ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage } from '../../../core/storage/browser-storage';

import { AnnotatedImage, Polygon } from './annotation.models';
import { PersistedAnnotations, persistedAnnotationsSchema } from './annotations.schemas';

/** Everything that is remembered: the frame and the polygons of every annotated image. */
export interface AnnotationsSnapshot {
    readonly images: readonly AnnotatedImage[];
    readonly polygons: readonly Polygon[];
}

const EMPTY_SNAPSHOT: AnnotationsSnapshot = { images: [], polygons: [] };

/**
 * The polygons' door to the browser profile (FR-016): one JSON document under
 * the configured key, through the shared `BrowserStorage` so a private window
 * or a full quota degrade to the session instead of failing. On the way in
 * the document is validated; anything unreadable — a corrupted document, an
 * older version, a broken entry, a polygon of an image that is gone — is
 * dropped and counted, never thrown (FR-017).
 */
@Injectable({ providedIn: 'root' })
export class AnnotationsStorage {
    private readonly storage = inject(BrowserStorage);
    private readonly config = inject(ANNOTATIONS_CONFIG);
    private readonly logger = inject(AppLogger);

    load(): AnnotationsSnapshot {
        const raw = this.storage.get(this.config.storageKey);
        if (raw === null) return EMPTY_SNAPSHOT;

        const parsed = persistedAnnotationsSchema.safeParse(parseJson(raw));
        if (!parsed.success) {
            this.logger.warn('Stored annotations are unreadable; starting without any', {
                key: this.config.storageKey,
            });
            return EMPTY_SNAPSHOT;
        }

        const { snapshot, dropped } = toSnapshot(parsed.data);
        if (dropped > 0) this.logger.warn('Dropped stored annotations that could not be read', { dropped });
        return snapshot;
    }

    save(snapshot: AnnotationsSnapshot): void {
        const document: PersistedAnnotations = { version: 1, ...snapshot };
        this.storage.set(this.config.storageKey, JSON.stringify(document));
    }
}

/** A syntax error is not an exception here — it is a document the schema will refuse. */
function parseJson(raw: string): unknown {
    try {
        return JSON.parse(raw);
    } catch {
        return undefined;
    }
}

/** Keeps the readable entries; a polygon also needs its image to be there (FR-017). */
function toSnapshot(persisted: PersistedAnnotations): { snapshot: AnnotationsSnapshot; dropped: number } {
    const images = persisted.images.filter(image => image !== null);
    const knownImages = new Set(images.map(image => image.id));
    const polygons = persisted.polygons
        .filter(polygon => polygon !== null)
        .filter(polygon => knownImages.has(polygon.imageId));
    const dropped = persisted.images.length - images.length + persisted.polygons.length - polygons.length;
    return { snapshot: { images, polygons }, dropped };
}
