import { LocalChange, TrackedCause, TrackedImage, TrackedPhrase, TrackedPolygon, TrackedSnapshot } from './sync.models';
import { ImageRecord, PhraseRecord, PolygonRecord } from './sync.schemas';

const CHANGE: TrackedCause = { kind: 'change' };

/**
 * FR-008, FR-013 (plan «Tracking»): what changed between two snapshots of
 * the stores, as changes to queue. NgRx state is immutable, so an item whose
 * object is new changed and is sent whole (`put`), and an item that is gone
 * was removed — which covers the history's prefix replacement and its
 * 100-phrase eviction and the editor's frame rescale without repeating
 * their rules. A clear is one change, not one removal per item. What came
 * from the account or another tab (`untracked`) is never sent back.
 *
 * Cost: references only, one pass over each list that changed — nothing is
 * serialised on the keystroke or pointer path.
 */
export function diffSnapshots(prev: TrackedSnapshot, next: TrackedSnapshot, cause = CHANGE): LocalChange[] {
    if (cause.kind === 'untracked') return [];
    const changes: LocalChange[] = [];

    if (cause.kind === 'history-cleared') changes.push({ op: 'history.clear' });
    if (prev.phrases !== next.phrases) {
        diffPhrases(prev.phrases, next.phrases, cause.kind === 'history-cleared', changes);
    }

    if (cause.kind === 'image-cleared') changes.push({ op: 'image.clear', imageId: cause.imageId });
    if (prev.images !== next.images || prev.polygons !== next.polygons) {
        diffAnnotations(prev, next, cause.kind === 'image-cleared' ? cause.imageId : null, changes);
    }
    return changes;
}

function diffPhrases(
    prev: readonly TrackedPhrase[],
    next: readonly TrackedPhrase[],
    isCleared: boolean,
    changes: LocalChange[],
): void {
    const before = new Map(prev.map(entry => [entry.phrase, entry]));
    for (const entry of next) {
        if (before.get(entry.phrase) !== entry) changes.push({ op: 'phrase.put', phrase: toPhraseRecord(entry) });
        before.delete(entry.phrase);
    }
    if (isCleared) return;
    for (const gone of before.keys()) changes.push({ op: 'phrase.remove', phrase: gone });
}

/**
 * A polygon travels with its image. An image is sent on its own only when
 * its frame or title changed, it holds a polygon (FR-027: an image without
 * polygons is not annotated) and none of its polygons already carries it.
 */
function diffAnnotations(
    prev: TrackedSnapshot,
    next: TrackedSnapshot,
    clearedImageId: string | null,
    changes: LocalChange[],
): void {
    const images = new Map(next.images.map(image => [image.id, image]));
    const polygonsBefore = new Map(prev.polygons.map(polygon => [polygon.id, polygon]));
    const annotated = new Set<string>();
    const carried = new Set<string>();

    for (const polygon of next.polygons) {
        annotated.add(polygon.imageId);
        const isUnchanged = polygonsBefore.get(polygon.id) === polygon;
        polygonsBefore.delete(polygon.id);
        const image = images.get(polygon.imageId);
        // The editor draws only over a measured frame, so a polygon always has its image.
        if (isUnchanged || !image) continue;
        changes.push({ op: 'polygon.put', polygon: toPolygonRecord(polygon), image: toImageRecord(image) });
        carried.add(image.id);
    }

    for (const gone of polygonsBefore.values()) {
        if (gone.imageId === clearedImageId) continue;
        changes.push({ op: 'polygon.remove', polygonId: gone.id, imageId: gone.imageId });
    }

    if (prev.images === next.images) return;
    const imagesBefore = new Map(prev.images.map(image => [image.id, image]));
    for (const image of next.images) {
        if (imagesBefore.get(image.id) === image || !annotated.has(image.id) || carried.has(image.id)) continue;
        changes.push({ op: 'image.put', image: toImageRecord(image) });
    }
}

/** The wire record only — `words` and anything else a store keeps stay on the device (FR-026). */
/**
 * FR-026 (owner 2026-12-04): a phrase goes out first used no later than last used. Its first use may come
 * with a pulled record, on the clock of a device that ran ahead of this one; the account refuses the
 * reverse, so the first use is brought back to the last.
 */
export function toPhraseRecord(entry: TrackedPhrase): PhraseRecord {
    return {
        phrase: entry.phrase,
        firstUsedAt: Math.min(entry.firstUsedAt, entry.lastUsedAt),
        lastUsedAt: entry.lastUsedAt,
        useCount: entry.useCount,
        openCount: entry.openCount,
        lastMatchCount: entry.lastMatchCount,
    };
}

export function toImageRecord(image: TrackedImage): ImageRecord {
    return {
        id: image.id,
        frameWidth: image.frameWidth,
        frameHeight: image.frameHeight,
        ...(image.title === undefined ? {} : { title: image.title }),
    };
}

/**
 * FR-006: a polygon saved before sync changed last when it was created. FR-026 (owner 2026-12-05): it goes
 * out created no later than it last changed — a move made after the device's clock went back would
 * otherwise read as changed before it was created, which the account refuses.
 */
export function toPolygonRecord(polygon: TrackedPolygon): PolygonRecord {
    const changedAt = polygon.changedAt ?? polygon.createdAt;
    return {
        id: polygon.id,
        imageId: polygon.imageId,
        vertices: polygon.vertices.map(vertex => ({ x: vertex.x, y: vertex.y })),
        rotation: polygon.rotation,
        colorIndex: polygon.colorIndex,
        order: polygon.order,
        createdAt: Math.min(polygon.createdAt, changedAt),
        changedAt,
    };
}
