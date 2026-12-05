import { diffSnapshots, toPhraseRecord, toPolygonRecord } from './diff';
import { TrackedImage, TrackedPhrase, TrackedPolygon, TrackedSnapshot } from './sync.models';
import { phraseRecordSchema, polygonRecordSchema } from './sync.schemas';

const T0 = 1_764_850_000_000;

function phrase(text: string, overrides: Partial<TrackedPhrase> = {}): TrackedPhrase & { words: string[] } {
    return {
        phrase: text,
        words: text.split(' '),
        firstUsedAt: T0,
        lastUsedAt: T0,
        useCount: 1,
        openCount: 0,
        lastMatchCount: 10,
        ...overrides,
    };
}

function image(id: string, overrides: Partial<TrackedImage> = {}): TrackedImage {
    return { id, frameWidth: 800, frameHeight: 600, ...overrides };
}

function polygon(id: string, imageId = 'PIA1', overrides: Partial<TrackedPolygon> = {}): TrackedPolygon {
    return {
        id,
        imageId,
        vertices: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
            { x: 0, y: 100 },
        ],
        rotation: 0,
        colorIndex: 0,
        order: 0,
        createdAt: T0,
        changedAt: T0,
        ...overrides,
    };
}

function snapshot(parts: Partial<TrackedSnapshot> = {}): TrackedSnapshot {
    return { phrases: [], images: [], polygons: [], ...parts };
}

const RECORD = { firstUsedAt: T0, lastUsedAt: T0, useCount: 1, openCount: 0, lastMatchCount: 10 };

describe('diffSnapshots', () => {
    describe('phrases', () => {
        it('FR-008: a phrase remembered for the first time is sent whole, without the derived words', () => {
            const changes = diffSnapshots(snapshot(), snapshot({ phrases: [phrase('moon')] }));
            expect(changes).toEqual([{ op: 'phrase.put', phrase: { phrase: 'moon', ...RECORD } }]);
        });

        it('FR-008: a phrase used or opened again — a new object — is sent whole; untouched ones are not', () => {
            const moon = phrase('moon');
            const mars = phrase('mars');
            const usedAgain = { ...moon, useCount: 2, lastUsedAt: T0 + 1000 };
            const changes = diffSnapshots(
                snapshot({ phrases: [moon, mars] }),
                snapshot({ phrases: [usedAgain, mars] }),
            );
            expect(changes).toEqual([
                { op: 'phrase.put', phrase: { phrase: 'moon', ...RECORD, useCount: 2, lastUsedAt: T0 + 1000 } },
            ]);
        });

        it('FR-008: a removed phrase is sent as a removal', () => {
            const moon = phrase('moon');
            expect(diffSnapshots(snapshot({ phrases: [moon] }), snapshot())).toEqual([
                { op: 'phrase.remove', phrase: 'moon' },
            ]);
        });

        it('FR-008 (history FR-003): "moo" replaced by "moon" is a removal and a put, without repeating the rule', () => {
            const moo = phrase('moo');
            const changes = diffSnapshots(snapshot({ phrases: [moo] }), snapshot({ phrases: [phrase('moon')] }));
            expect(changes).toEqual(
                expect.arrayContaining([
                    { op: 'phrase.put', phrase: { phrase: 'moon', ...RECORD } },
                    { op: 'phrase.remove', phrase: 'moo' },
                ]),
            );
            expect(changes).toHaveLength(2);
        });

        it('FR-008 (history FR-004): the phrase evicted by the 100-phrase cap is sent as a removal', () => {
            const old = Array.from({ length: 100 }, (_, i) => phrase(`phrase ${i}`, { lastUsedAt: T0 + i }));
            const newest = phrase('newest', { lastUsedAt: T0 + 500 });
            const next = [...old.slice(1), newest];
            const changes = diffSnapshots(snapshot({ phrases: old }), snapshot({ phrases: next }));
            expect(changes).toEqual(
                expect.arrayContaining([
                    { op: 'phrase.put', phrase: { phrase: 'newest', ...RECORD, lastUsedAt: T0 + 500 } },
                    { op: 'phrase.remove', phrase: 'phrase 0' },
                ]),
            );
            expect(changes).toHaveLength(2);
        });

        it('FR-008, FR-012: clearing the history is one change, not one removal per phrase', () => {
            const changes = diffSnapshots(snapshot({ phrases: [phrase('moon'), phrase('mars')] }), snapshot(), {
                kind: 'history-cleared',
            });
            expect(changes).toEqual([{ op: 'history.clear' }]);
        });

        it('FR-012: clearing an already empty history is still sent — the account may hold phrases', () => {
            const empty = snapshot();
            expect(diffSnapshots(empty, empty, { kind: 'history-cleared' })).toEqual([{ op: 'history.clear' }]);
        });
    });

    describe('polygons and images', () => {
        it('FR-008: a closed polygon is sent with its image, so the order of changes never matters', () => {
            const before = snapshot({ images: [image('PIA1', { title: 'Gale crater' })] });
            const after = snapshot({ images: before.images, polygons: [polygon('p1')] });
            expect(diffSnapshots(before, after)).toEqual([
                {
                    op: 'polygon.put',
                    polygon: polygon('p1'),
                    image: { id: 'PIA1', frameWidth: 800, frameHeight: 600, title: 'Gale crater' },
                },
            ]);
        });

        it('FR-008: a moved or rotated polygon is sent whole; its untouched neighbours are not', () => {
            const images = [image('PIA1')];
            const p1 = polygon('p1');
            const p2 = polygon('p2', 'PIA1', { order: 1 });
            const moved = { ...p1, vertices: [{ x: 5, y: 5 }, ...p1.vertices.slice(1)], changedAt: T0 + 5 };
            const changes = diffSnapshots(
                snapshot({ images, polygons: [p1, p2] }),
                snapshot({ images, polygons: [moved, p2] }),
            );
            expect(changes).toEqual([{ op: 'polygon.put', polygon: moved, image: image('PIA1') }]);
        });

        it('FR-006, FR-026: a polygon saved before sync has no change time — it is sent as its creation time', () => {
            const { changedAt: _changedAt, ...legacy } = polygon('p1');
            const images = [image('PIA1')];
            const changes = diffSnapshots(snapshot({ images }), snapshot({ images, polygons: [legacy] }));
            expect(changes).toEqual([
                { op: 'polygon.put', polygon: { ...legacy, changedAt: T0 }, image: image('PIA1') },
            ]);
        });

        it('FR-008: a deleted polygon is sent as a removal with its image', () => {
            const images = [image('PIA1')];
            expect(diffSnapshots(snapshot({ images, polygons: [polygon('p1')] }), snapshot({ images }))).toEqual([
                { op: 'polygon.remove', polygonId: 'p1', imageId: 'PIA1' },
            ]);
        });

        it('FR-008, FR-012: removing every polygon of an image is one change; other images are untouched', () => {
            const images = [image('PIA1'), image('PIA2')];
            const other = polygon('q1', 'PIA2');
            const changes = diffSnapshots(
                snapshot({ images, polygons: [polygon('p1'), polygon('p2', 'PIA1', { order: 1 }), other] }),
                snapshot({ images, polygons: [other] }),
                { kind: 'image-cleared', imageId: 'PIA1' },
            );
            expect(changes).toEqual([{ op: 'image.clear', imageId: 'PIA1' }]);
        });

        it('FR-008 (editor FR-024): a frame rescale sends every polygon of the image with the new frame, and nothing more', () => {
            const before = snapshot({ images: [image('PIA1')], polygons: [polygon('p1'), polygon('p2')] });
            const frame = image('PIA1', { frameWidth: 1600, frameHeight: 1200 });
            const rescaled = before.polygons.map(p => ({
                ...p,
                vertices: p.vertices.map(v => ({ x: v.x * 2, y: v.y * 2 })),
            }));
            const changes = diffSnapshots(before, snapshot({ images: [frame], polygons: rescaled }));
            expect(changes).toEqual([
                { op: 'polygon.put', polygon: rescaled[0], image: frame },
                { op: 'polygon.put', polygon: rescaled[1], image: frame },
            ]);
        });

        it('FR-007: a frame or title change of an annotated image alone is sent as the image', () => {
            const before = snapshot({ images: [image('PIA1')], polygons: [polygon('p1')] });
            const titled = image('PIA1', { title: 'Gale crater' });
            expect(diffSnapshots(before, snapshot({ images: [titled], polygons: before.polygons }))).toEqual([
                { op: 'image.put', image: titled },
            ]);
        });

        it('FR-027: an image without polygons is never sent — it does not count as annotated', () => {
            const changes = diffSnapshots(snapshot(), snapshot({ images: [image('PIA1', { title: 'Gale crater' })] }));
            expect(changes).toEqual([]);
        });
    });

    it('FR-008: what came from the account or another tab is never sent back — it only moves the baseline', () => {
        const before = snapshot();
        const after = snapshot({ phrases: [phrase('moon')], images: [image('PIA1')], polygons: [polygon('p1')] });
        expect(diffSnapshots(before, after, { kind: 'untracked' })).toEqual([]);
    });

    it('FR-013: the same snapshot twice is no change at all', () => {
        const same = snapshot({ phrases: [phrase('moon')], images: [image('PIA1')], polygons: [polygon('p1')] });
        expect(diffSnapshots(same, same)).toEqual([]);
        expect(diffSnapshots(same, { ...same })).toEqual([]);
    });

    it('FR-026: only the record fields are sent — anything else a store keeps stays on the device', () => {
        const extra = { ...polygon('p1'), selected: true };
        const images = [{ ...image('PIA1'), url: 'https://images.example/PIA1.jpg' }];
        const [change] = diffSnapshots(snapshot({ images }), snapshot({ images, polygons: [extra] }));
        expect(change).toEqual({ op: 'polygon.put', polygon: polygon('p1'), image: image('PIA1') });
    });
});

describe('toPhraseRecord', () => {
    it('sync FR-026 (owner 2026-12-04): a phrase used here after its first use on a device whose clock ran ahead goes out first used no later than last used', () => {
        // The first use came with a pulled record, on another device's clock; this device's clock is behind it.
        const entry = phrase('moon', { firstUsedAt: T0 + 60_000, lastUsedAt: T0, useCount: 2 });

        const record = toPhraseRecord(entry);

        expect(record).toMatchObject({ firstUsedAt: T0, lastUsedAt: T0 });
        expect(phraseRecordSchema.safeParse(record).success).toBe(true);
        expect(toPhraseRecord(phrase('mars', { firstUsedAt: T0, lastUsedAt: T0 + 1 }))).toMatchObject({
            firstUsedAt: T0,
            lastUsedAt: T0 + 1,
        });
    });
});

describe('toPolygonRecord', () => {
    it('sync FR-026 (owner 2026-12-05): a polygon moved after the device clock went back goes out created no later than it last changed', () => {
        const moved = polygon('p1', 'PIA1', { createdAt: T0 + 60_000, changedAt: T0 });

        const record = toPolygonRecord(moved);

        expect(record).toMatchObject({ createdAt: T0, changedAt: T0 });
        expect(polygonRecordSchema.safeParse(record).success).toBe(true);
        expect(toPolygonRecord(polygon('p2', 'PIA1', { createdAt: T0, changedAt: T0 + 1 }))).toMatchObject({
            createdAt: T0,
            changedAt: T0 + 1,
        });
    });
});
