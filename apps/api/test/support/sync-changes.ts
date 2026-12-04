import { randomUUID } from 'node:crypto';

import type { ImageRecord, PhraseRecord, PolygonRecord, PushChanges, WireChange } from '@nasa-search/contracts';

/** When a change was made, on the device's clock, and what its author had pulled. */
export interface At {
    readonly madeAt: number;
    readonly baseCursor?: number;
    readonly id?: string;
}

function base(at: At): { id: string; madeAt: number; baseCursor: number } {
    return { id: at.id ?? randomUUID(), madeAt: at.madeAt, baseCursor: at.baseCursor ?? 0 };
}

export function phraseRecord(phrase: string, over: Partial<PhraseRecord> = {}): PhraseRecord {
    return {
        phrase,
        firstUsedAt: 1_000,
        lastUsedAt: 2_000,
        useCount: 1,
        openCount: 0,
        lastMatchCount: 10,
        ...over,
    };
}

export function imageRecord(id: string, over: Partial<ImageRecord> = {}): ImageRecord {
    return { id, frameWidth: 800, frameHeight: 600, ...over };
}

export function polygonRecord(id: string, imageId: string, over: Partial<PolygonRecord> = {}): PolygonRecord {
    return {
        id,
        imageId,
        vertices: [
            { x: 10, y: 10 },
            { x: 100, y: 10 },
            { x: 10, y: 100 },
        ],
        rotation: 0,
        colorIndex: 0,
        order: 0,
        createdAt: 1_000,
        changedAt: 1_000,
        ...over,
    };
}

export function phrasePut(at: At, phrase: PhraseRecord): WireChange {
    return { op: 'phrase.put', ...base(at), phrase };
}

export function phraseRemove(at: At, phrase: string): WireChange {
    return { op: 'phrase.remove', ...base(at), phrase };
}

export function historyClear(at: At): WireChange {
    return { op: 'history.clear', ...base(at) };
}

export function imagePut(at: At, image: ImageRecord): WireChange {
    return { op: 'image.put', ...base(at), image };
}

export function polygonPut(
    at: At,
    polygon: PolygonRecord,
    image: ImageRecord = imageRecord(polygon.imageId),
): WireChange {
    return { op: 'polygon.put', ...base(at), polygon, image };
}

export function polygonRemove(at: At, polygonId: string, imageId: string): WireChange {
    return { op: 'polygon.remove', ...base(at), polygonId, imageId };
}

export function imageClear(at: At, imageId: string): WireChange {
    return { op: 'image.clear', ...base(at), imageId };
}

export function pushOf(sentAt: number, changes: readonly WireChange[], dataVersion = 1): PushChanges {
    return { dataVersion, sentAt, changes: [...changes] };
}
