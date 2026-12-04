import { LocalChange } from './sync.models';
import { SyncRecord } from './sync.schemas';

/**
 * One key per item (ADR-0009 «Items and keys»): a phrase by its text, an
 * image and a polygon by their ids, each under its kind so equal texts of
 * different kinds never meet. A newer queued change of the same item
 * replaces the older one, and a pulled record of an item with a queued
 * change waits for the push to decide it (FR-010, FR-011). The two clears
 * are range changes with keys of their own.
 */
export function itemKeyOfChange(change: LocalChange): string {
    switch (change.op) {
        case 'phrase.put':
            return `phrase:${change.phrase.phrase}`;
        case 'phrase.remove':
            return `phrase:${change.phrase}`;
        case 'history.clear':
            return 'history:clear';
        case 'image.put':
            return `image:${change.image.id}`;
        case 'polygon.put':
            return `polygon:${change.polygon.id}`;
        case 'polygon.remove':
            return `polygon:${change.polygonId}`;
        case 'image.clear':
            return `image-polygons:${change.imageId}`;
    }
}

export function itemKeyOfRecord(record: SyncRecord): string {
    return `${record.kind}:${record.key}`;
}
