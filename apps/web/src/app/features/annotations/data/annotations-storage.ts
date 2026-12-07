import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage, StorageChange } from '../../../core/storage/browser-storage';
import { isRecord } from '../../../core/validation/checked';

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
        return this.read(this.storage.get(this.config.storageKey));
    }

    /**
     * A stored annotations document read by the same rules as `load` — sync FR-017 keeps an account's
     * copy aside, verbatim, while it is hidden. `null` (no document) reads as empty.
     */
    read(raw: string | null): AnnotationsSnapshot {
        if (raw === null) return EMPTY_SNAPSHOT;

        const parsed = persistedAnnotationsSchema.safeParse(withoutBlankTitles(parseJson(raw)));
        if (!parsed.success) {
            this.logger.warn('Stored annotations are unreadable; starting without any', {
                key: this.config.storageKey,
            });
            return EMPTY_SNAPSHOT;
        }

        const { snapshot, dropped } = toSnapshot(parsed.data, this.config.maxPolygonsPerImage);
        if (dropped > 0) this.logger.warn('Dropped stored annotations that could not be read', { dropped });
        return snapshot;
    }

    /**
     * Returns `true` when the snapshot reached the browser profile, `false`
     * when it lives in memory only. Never throws: it runs inside an effect,
     * and an exception there would end every annotations effect for the
     * session (the same lesson as the query history, review 2026-12-03).
     */
    save(snapshot: AnnotationsSnapshot): boolean {
        try {
            const document: PersistedAnnotations = { version: 1, ...snapshot };
            return this.storage.set(this.config.storageKey, JSON.stringify(document));
        } catch (error: unknown) {
            this.logger.warn('Annotations could not be saved; they stay in memory for this session', { error });
            return false;
        }
    }

    /** Another tab of the same profile changed the saved annotations (as query history FR-025). */
    changes(): Observable<StorageChange> {
        return this.storage.changes(this.config.storageKey);
    }
}

/**
 * Annotated-images (owner 2026-12-07: "Treat \"\" as a missing title"), polygon-editor FR-017 (changed
 * 2026-12-07): an empty or whitespace-only title is no title, not unreadable data — removed before the
 * schema (which wants 1–500 characters) reads the image, so the image and its polygons are kept and the
 * library's title is fetched as for any untitled image.
 */
function withoutBlankTitles(document: unknown): unknown {
    if (!isRecord(document) || !Array.isArray(document['images'])) return document;
    const images: unknown[] = document['images'];
    return {
        ...document,
        images: images.map(image => {
            if (!isRecord(image) || typeof image['title'] !== 'string' || image['title'].trim() !== '') return image;
            const { title: _blank, ...untitled } = image;
            return untitled;
        }),
    };
}

/** A syntax error is not an exception here — it is a document the schema will refuse. */
function parseJson(raw: string): unknown {
    try {
        return JSON.parse(raw);
    } catch {
        return undefined;
    }
}

/**
 * Keeps the readable entries; a polygon also needs its image to be there
 * (FR-017). An image never holds more than the per-image limit (FR-011),
 * whatever the document says — a tampered profile must not freeze the
 * editor (review, 2026-12-03); the top of each stack is kept.
 */
function toSnapshot(
    persisted: PersistedAnnotations,
    maxPerImage: number,
): { snapshot: AnnotationsSnapshot; dropped: number } {
    const images = persisted.images.filter(image => image !== null);
    const knownImages = new Set(images.map(image => image.id));
    // sync FR-026: data saved before sync is upgraded — a polygon without a change time changed when created.
    const readable = persisted.polygons
        .filter(polygon => polygon !== null)
        .filter(polygon => knownImages.has(polygon.imageId))
        .map((polygon): Polygon => ({ ...polygon, changedAt: polygon.changedAt ?? polygon.createdAt }));
    const byImage = new Map<string, Polygon[]>();
    for (const polygon of readable) byImage.set(polygon.imageId, [...(byImage.get(polygon.imageId) ?? []), polygon]);
    const kept = new Set(
        [...byImage.values()].flatMap(stack => [...stack].sort((a, b) => b.order - a.order).slice(0, maxPerImage)),
    );
    const polygons = readable.filter(polygon => kept.has(polygon));
    const dropped = persisted.images.length - images.length + persisted.polygons.length - polygons.length;
    return { snapshot: { images, polygons }, dropped };
}
