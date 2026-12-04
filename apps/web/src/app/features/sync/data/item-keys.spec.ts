import { itemKeyOfChange, itemKeyOfRecord } from './item-keys';
import { LocalChange } from './sync.models';
import { SyncRecord } from './sync.schemas';

const PHRASE = { phrase: 'moon', firstUsedAt: 1, lastUsedAt: 2, useCount: 1, openCount: 0, lastMatchCount: 3 };
const IMAGE = { id: 'PIA1', frameWidth: 800, frameHeight: 600 };
const POLYGON = {
    id: 'p1',
    imageId: 'PIA1',
    vertices: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 0, y: 1 },
    ],
    rotation: 0,
    colorIndex: 0,
    order: 0,
    createdAt: 1,
    changedAt: 1,
};

describe('item keys', () => {
    it('FR-011, ADR-0009: a change and the record of the same item share one key; a put and a removal too', () => {
        const pairs: [LocalChange, SyncRecord][] = [
            [
                { op: 'phrase.put', phrase: PHRASE },
                { seq: 1, kind: 'phrase', key: 'moon', removed: true },
            ],
            [
                { op: 'phrase.remove', phrase: 'moon' },
                { seq: 1, kind: 'phrase', key: 'moon', removed: false, phrase: PHRASE },
            ],
            [
                { op: 'image.put', image: IMAGE },
                { seq: 1, kind: 'image', key: 'PIA1', image: IMAGE },
            ],
            [
                { op: 'polygon.put', polygon: POLYGON, image: IMAGE },
                { seq: 1, kind: 'polygon', key: 'p1', removed: true, imageId: 'PIA1' },
            ],
            [
                { op: 'polygon.remove', polygonId: 'p1', imageId: 'PIA1' },
                { seq: 1, kind: 'polygon', key: 'p1', removed: false, polygon: POLYGON },
            ],
        ];
        for (const [change, record] of pairs) expect(itemKeyOfChange(change)).toBe(itemKeyOfRecord(record));
    });

    it('FR-011: different kinds never share a key, even with the same text', () => {
        const keys = new Set([
            itemKeyOfChange({ op: 'phrase.remove', phrase: 'pia1' }),
            itemKeyOfChange({ op: 'image.put', image: { ...IMAGE, id: 'pia1' } }),
            itemKeyOfChange({ op: 'polygon.remove', polygonId: 'pia1', imageId: 'x' }),
            itemKeyOfChange({ op: 'image.clear', imageId: 'pia1' }),
            itemKeyOfChange({ op: 'history.clear' }),
        ]);
        expect(keys.size).toBe(5);
    });

    it('FR-012: a clear has a key of its own, so it never replaces — nor is replaced by — a change of one item', () => {
        expect(itemKeyOfChange({ op: 'history.clear' })).toBe('history:clear');
        expect(itemKeyOfChange({ op: 'image.clear', imageId: 'PIA1' })).toBe('image-polygons:PIA1');
    });
});
