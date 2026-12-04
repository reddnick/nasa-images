import { applyRemote } from './apply-remote';
import { ImageRecord, PhraseRecord, PolygonRecord, SyncRecord } from './sync.schemas';

function phrase(text: string, useCount = 1): PhraseRecord {
    return { phrase: text, firstUsedAt: 1, lastUsedAt: 2, useCount, openCount: 0, lastMatchCount: 3 };
}

function image(id: string, frameWidth = 800): ImageRecord {
    return { id, frameWidth, frameHeight: 600 };
}

function polygon(id: string, order = 0): PolygonRecord {
    return {
        id,
        imageId: 'PIA1',
        vertices: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 0, y: 1 },
        ],
        rotation: 0,
        colorIndex: 0,
        order,
        createdAt: 1,
        changedAt: 1,
    };
}

const NOTHING = new Set<string>();

describe('applyRemote', () => {
    it('FR-009: every kind of record becomes the change of its store', () => {
        const records: SyncRecord[] = [
            { seq: 1, kind: 'phrase', key: 'moon', removed: false, phrase: phrase('moon') },
            { seq: 2, kind: 'phrase', key: 'mars', removed: true },
            { seq: 3, kind: 'image', key: 'PIA1', image: image('PIA1') },
            { seq: 4, kind: 'polygon', key: 'p1', removed: false, polygon: polygon('p1') },
            { seq: 5, kind: 'polygon', key: 'p2', removed: true, imageId: 'PIA1' },
        ];
        expect(applyRemote(records, NOTHING)).toEqual({
            history: { upserts: [phrase('moon')], removals: ['mars'] },
            annotations: { images: [image('PIA1')], polygons: [polygon('p1')], removedPolygonIds: ['p2'] },
        });
    });

    it('FR-011: of two versions of one item, the later in the account’s order wins whole, whatever order they came in', () => {
        const records: SyncRecord[] = [
            { seq: 9, kind: 'phrase', key: 'moon', removed: false, phrase: phrase('moon', 3) },
            { seq: 4, kind: 'phrase', key: 'moon', removed: false, phrase: phrase('moon', 1) },
            { seq: 7, kind: 'polygon', key: 'p1', removed: true, imageId: 'PIA1' },
            { seq: 8, kind: 'polygon', key: 'p1', removed: false, polygon: polygon('p1', 2) },
            { seq: 5, kind: 'image', key: 'PIA1', image: image('PIA1', 1600) },
            { seq: 2, kind: 'image', key: 'PIA1', image: image('PIA1', 800) },
        ];
        expect(applyRemote(records, NOTHING)).toEqual({
            history: { upserts: [phrase('moon', 3)], removals: [] },
            annotations: { images: [image('PIA1', 1600)], polygons: [polygon('p1', 2)], removedPolygonIds: [] },
        });
    });

    it('FR-012: a removal that came after a put of the same item removes it', () => {
        const records: SyncRecord[] = [
            { seq: 1, kind: 'phrase', key: 'moon', removed: false, phrase: phrase('moon') },
            { seq: 2, kind: 'phrase', key: 'moon', removed: true },
            { seq: 3, kind: 'polygon', key: 'p1', removed: false, polygon: polygon('p1') },
            { seq: 4, kind: 'polygon', key: 'p1', removed: true, imageId: 'PIA1' },
        ];
        expect(applyRemote(records, NOTHING)).toEqual({
            history: { upserts: [], removals: ['moon'] },
            annotations: { images: [], polygons: [], removedPolygonIds: ['p1'] },
        });
    });

    it('FR-010, FR-011: an item with a change of this device still waiting is skipped — the push decides it', () => {
        const records: SyncRecord[] = [
            { seq: 1, kind: 'phrase', key: 'moon', removed: true },
            { seq: 2, kind: 'phrase', key: 'mars', removed: false, phrase: phrase('mars') },
            { seq: 3, kind: 'image', key: 'PIA1', image: image('PIA1', 1600) },
            { seq: 4, kind: 'polygon', key: 'p1', removed: false, polygon: polygon('p1') },
            { seq: 5, kind: 'polygon', key: 'p2', removed: false, polygon: polygon('p2') },
        ];
        const pending = new Set(['phrase:moon', 'image:PIA1', 'polygon:p1']);
        expect(applyRemote(records, pending)).toEqual({
            history: { upserts: [phrase('mars')], removals: [] },
            annotations: { images: [], polygons: [polygon('p2')], removedPolygonIds: [] },
        });
    });

    it('FR-011: a waiting clear does not hold back single items — a phrase used elsewhere after the clear must survive', () => {
        const records: SyncRecord[] = [{ seq: 1, kind: 'phrase', key: 'moon', removed: false, phrase: phrase('moon') }];
        const pending = new Set(['history:clear', 'image-polygons:PIA1']);
        expect(applyRemote(records, pending).history.upserts).toEqual([phrase('moon')]);
    });

    it('nothing pulled is nothing to apply', () => {
        expect(applyRemote([], NOTHING)).toEqual({
            history: { upserts: [], removals: [] },
            annotations: { images: [], polygons: [], removedPolygonIds: [] },
        });
    });
});
