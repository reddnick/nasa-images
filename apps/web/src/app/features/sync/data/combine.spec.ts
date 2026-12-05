import { combine, combinedMadeAt, CombineLimits } from './combine';
import { LocalChange, TrackedImage, TrackedPhrase, TrackedPolygon, TrackedSnapshot } from './sync.models';

const T0 = 1_764_850_000_000;
const LIMITS: CombineLimits = { maxPhrases: 100, maxPolygonsPerImage: 20 };

function phrase(text: string, overrides: Partial<TrackedPhrase> = {}): TrackedPhrase {
    return {
        phrase: text,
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

function polygon(id: string, overrides: Partial<TrackedPolygon> = {}): TrackedPolygon {
    return {
        id,
        imageId: 'PIA1',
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

function copy(parts: Partial<TrackedSnapshot> = {}): TrackedSnapshot {
    return { phrases: [], images: [], polygons: [], ...parts };
}

function ops(changes: readonly LocalChange[]): string[] {
    return changes
        .map(change => {
            switch (change.op) {
                case 'phrase.put':
                    return `put phrase ${change.phrase.phrase}`;
                case 'phrase.remove':
                    return `remove phrase ${change.phrase}`;
                case 'polygon.put':
                    return `put polygon ${change.polygon.id}`;
                case 'polygon.remove':
                    return `remove polygon ${change.polygonId}`;
                case 'image.put':
                    return `put image ${change.image.id}`;
                default:
                    return change.op;
            }
        })
        .sort();
}

describe('combine', () => {
    describe('phrases (FR-006)', () => {
        it('FR-006: equal phrases become one — counts added, earliest first use, latest last use, newer match count', () => {
            const local = copy({
                phrases: [
                    phrase('moon', {
                        firstUsedAt: T0 - 50,
                        lastUsedAt: T0 + 20,
                        useCount: 2,
                        openCount: 1,
                        lastMatchCount: 7,
                    }),
                ],
            });
            const account = copy({
                phrases: [
                    phrase('moon', {
                        firstUsedAt: T0 - 10,
                        lastUsedAt: T0 + 10,
                        useCount: 3,
                        openCount: 4,
                        lastMatchCount: 9,
                    }),
                ],
            });
            const result = combine(local, account, 0, LIMITS);
            expect(result.snapshot.phrases).toEqual([
                {
                    phrase: 'moon',
                    firstUsedAt: T0 - 50,
                    lastUsedAt: T0 + 20,
                    useCount: 5,
                    openCount: 5,
                    lastMatchCount: 7,
                },
            ]);
            expect(result.changes).toEqual([{ op: 'phrase.put', phrase: result.snapshot.phrases[0] }]);
            expect(result.summary.phrasesAdded).toBe(0);
        });

        it('FR-006: on the same last use the account’s match count stays (the rule the history storage already applies)', () => {
            const result = combine(
                copy({ phrases: [phrase('moon', { lastMatchCount: 1 })] }),
                copy({ phrases: [phrase('moon', { lastMatchCount: 2 })] }),
                0,
                LIMITS,
            );
            expect(result.snapshot.phrases[0]?.lastMatchCount).toBe(2);
        });

        it('FR-005, FR-007: a phrase new to the account is added and counted; an account-only phrase is left alone', () => {
            const result = combine(copy({ phrases: [phrase('mars')] }), copy({ phrases: [phrase('moon')] }), 0, LIMITS);
            expect(result.snapshot.phrases.map(p => p.phrase).sort()).toEqual(['mars', 'moon']);
            expect(ops(result.changes)).toEqual(['put phrase mars']);
            expect(result.summary.phrasesAdded).toBe(1);
        });

        it('FR-006, Edge Cases: above the cap the least recently used go — an account phrase is removed, a device phrase is not sent', () => {
            const limits = { ...LIMITS, maxPhrases: 2 };
            const local = copy({
                phrases: [phrase('device old', { lastUsedAt: T0 - 5 }), phrase('device new', { lastUsedAt: T0 + 5 })],
            });
            const account = copy({
                phrases: [phrase('account old', { lastUsedAt: T0 - 9 }), phrase('account new', { lastUsedAt: T0 + 9 })],
            });
            const result = combine(local, account, 0, limits);
            expect(result.snapshot.phrases.map(p => p.phrase).sort()).toEqual(['account new', 'device new']);
            expect(ops(result.changes)).toEqual(['put phrase device new', 'remove phrase account old']);
            expect(result.summary.phrasesAdded).toBe(1);
        });
    });

    describe('polygons (FR-006)', () => {
        it('FR-006: polygons of both sides on one image are all kept; the device’s are added above the account’s', () => {
            const local = copy({
                images: [image('PIA1')],
                polygons: [polygon('d2', { order: 1, colorIndex: 1 }), polygon('d1', { order: 0, colorIndex: 0 })],
            });
            const account = copy({
                images: [image('PIA1')],
                polygons: [polygon('a1', { order: 0, colorIndex: 0 }), polygon('a2', { order: 3, colorIndex: 3 })],
            });
            const result = combine(local, account, 0, LIMITS);
            const byId = new Map(result.snapshot.polygons.map(p => [p.id, p]));
            expect([...byId.keys()].sort()).toEqual(['a1', 'a2', 'd1', 'd2']);
            expect(byId.get('a1')).toMatchObject({ order: 0, colorIndex: 0 });
            expect(byId.get('a2')).toMatchObject({ order: 3, colorIndex: 3 });
            expect(byId.get('d1')).toMatchObject({ order: 4, colorIndex: 0 });
            expect(byId.get('d2')).toMatchObject({ order: 5, colorIndex: 1 });
            expect(ops(result.changes)).toEqual(['put polygon d1', 'put polygon d2']);
        });

        it("QA 2026-12-04 SPEC-GAP, FR-006 (owner 2026-12-04): a device polygon keeps its colour; the device's go above the account's in their own order", () => {
            const local = copy({
                images: [image('PIA1')],
                polygons: [
                    polygon('d3', { order: 2, colorIndex: 4 }),
                    polygon('d1', { order: 0, colorIndex: 0 }),
                    polygon('d2', { order: 1, colorIndex: 0 }),
                ],
            });
            const account = copy({
                images: [image('PIA1')],
                polygons: [polygon('a1', { order: 0, colorIndex: 0 }), polygon('a2', { order: 5, colorIndex: 5 })],
            });

            const result = combine(local, account, 0, LIMITS);

            const stack = [...result.snapshot.polygons]
                .sort((a, b) => a.order - b.order)
                .map(p => [p.id, p.order, p.colorIndex]);
            // Two of one colour side by side are acceptable (owner).
            expect(stack).toEqual([
                ['a1', 0, 0],
                ['a2', 5, 5],
                ['d1', 6, 0],
                ['d2', 7, 0],
                ['d3', 8, 4],
            ]);
            const sent = result.changes.flatMap(change => (change.op === 'polygon.put' ? [change.polygon] : []));
            expect(sent.map(p => [p.id, p.order, p.colorIndex])).toEqual([
                ['d1', 6, 0],
                ['d2', 7, 0],
                ['d3', 8, 4],
            ]);
        });

        it('FR-006: a copy of the same polygon is kept once — the later change wins, in the account’s place in the stack', () => {
            const local = copy({
                images: [image('PIA1')],
                polygons: [polygon('p1', { rotation: 1, changedAt: T0 + 50, order: 7, colorIndex: 1 })],
            });
            const account = copy({
                images: [image('PIA1')],
                polygons: [polygon('p1', { rotation: 2, changedAt: T0 + 10, order: 2, colorIndex: 2 })],
            });
            const result = combine(local, account, 0, LIMITS);
            expect(result.snapshot.polygons).toEqual([
                { ...polygon('p1'), rotation: 1, changedAt: T0 + 50, order: 2, colorIndex: 2 },
            ]);
            expect(ops(result.changes)).toEqual(['put polygon p1']);
        });

        it('sync web review, 2026-12-04: a device polygon whose id the account uses on another image is not combined, and is counted', () => {
            const local = copy({
                images: [image('PIA1'), image('PIA2')],
                polygons: [polygon('p1', { imageId: 'PIA2', changedAt: T0 + 50 })],
            });
            const account = copy({ images: [image('PIA1')], polygons: [polygon('p1')] });
            const result = combine(local, account, 0, LIMITS);
            expect(result.snapshot.polygons).toEqual([polygon('p1')]);
            expect(result.changes).toEqual([]);
            expect(result.collidingPolygonIds).toEqual(['p1']);
            expect(combine(account, account, 0, LIMITS).collidingPolygonIds).toEqual([]);
        });

        it('FR-006: when the account’s copy of the same polygon is the later one, nothing is sent', () => {
            const local = copy({ images: [image('PIA1')], polygons: [polygon('p1', { rotation: 1, changedAt: T0 })] });
            const account = copy({
                images: [image('PIA1')],
                polygons: [polygon('p1', { rotation: 2, changedAt: T0 + 9 })],
            });
            const result = combine(local, account, 0, LIMITS);
            expect(result.snapshot.polygons).toEqual([polygon('p1', { rotation: 2, changedAt: T0 + 9 })]);
            expect(result.changes).toEqual([]);
        });

        it('FR-006, FR-007: above 20 on an image the most recently changed stay; the image is named by its title', () => {
            const limits = { ...LIMITS, maxPolygonsPerImage: 2 };
            const local = copy({
                images: [image('PIA1', { title: 'Device title' })],
                polygons: [polygon('d-old', { changedAt: T0 - 5 }), polygon('d-new', { changedAt: T0 + 5 })],
            });
            const account = copy({
                images: [image('PIA1', { title: 'Gale crater' })],
                polygons: [polygon('a-old', { changedAt: T0 - 9 }), polygon('a-new', { changedAt: T0 + 9 })],
            });
            const result = combine(local, account, 0, limits);
            expect(result.snapshot.polygons.map(p => p.id).sort()).toEqual(['a-new', 'd-new']);
            expect(ops(result.changes)).toEqual(['put polygon d-new', 'remove polygon a-old']);
            expect(result.summary.trimmed).toEqual([{ imageId: 'PIA1', title: 'Gale crater' }]);
        });

        it('FR-007: an image that lost polygons is named by the device’s title when the account has none, else by its id', () => {
            const limits = { ...LIMITS, maxPolygonsPerImage: 1 };
            const local = copy({
                images: [image('PIA1', { title: 'Device title' }), image('PIA2')],
                polygons: [polygon('d1'), polygon('d2', { imageId: 'PIA2' })],
            });
            const account = copy({
                images: [image('PIA1'), image('PIA2')],
                polygons: [polygon('a1', { changedAt: T0 + 1 }), polygon('a2', { imageId: 'PIA2', changedAt: T0 + 1 })],
            });
            expect(combine(local, account, 0, limits).summary.trimmed).toEqual([
                { imageId: 'PIA1', title: 'Device title' },
                { imageId: 'PIA2', title: 'PIA2' },
            ]);
        });

        it('FR-006 (editor FR-024): when the frames differ the account’s wins and device polygons are rescaled to it', () => {
            const local = copy({
                images: [image('PIA1', { frameWidth: 400, frameHeight: 300 })],
                polygons: [polygon('d1')],
            });
            const account = copy({ images: [image('PIA1', { frameWidth: 800, frameHeight: 600 })], polygons: [] });
            const result = combine(local, account, 0, LIMITS);
            expect(result.snapshot.images).toEqual([image('PIA1')]);
            expect(result.snapshot.polygons[0]?.vertices).toEqual([
                { x: 0, y: 0 },
                { x: 200, y: 0 },
                { x: 0, y: 200 },
            ]);
            const [change] = result.changes;
            expect(change).toMatchObject({ op: 'polygon.put', image: image('PIA1') });
        });

        it('FR-007: an image keeps the account’s title, else gains the device’s — and the account learns it with the polygon', () => {
            const local = copy({ images: [image('PIA1', { title: 'Device title' })], polygons: [polygon('d1')] });
            const account = copy({ images: [image('PIA1')] });
            const result = combine(local, account, 0, LIMITS);
            expect(result.snapshot.images).toEqual([image('PIA1', { title: 'Device title' })]);
            expect(result.changes).toEqual([
                { op: 'polygon.put', polygon: polygon('d1'), image: image('PIA1', { title: 'Device title' }) },
            ]);
        });

        it('FR-005, FR-007: an annotated account image learns the device’s title even when no polygon is sent', () => {
            const local = copy({ images: [image('PIA1', { title: 'Device title' })] });
            const account = copy({ images: [image('PIA1')], polygons: [polygon('a1')] });
            expect(combine(local, account, 0, LIMITS).changes).toEqual([
                { op: 'image.put', image: image('PIA1', { title: 'Device title' }) },
            ]);
        });

        it('FR-005: images of only one side are kept as they are; one without polygons is never sent', () => {
            const local = copy({ images: [image('LOCAL')] });
            const account = copy({ images: [image('ACCOUNT')], polygons: [polygon('a1', { imageId: 'ACCOUNT' })] });
            const result = combine(local, account, 0, LIMITS);
            expect(result.snapshot.images.map(i => i.id).sort()).toEqual(['ACCOUNT', 'LOCAL']);
            expect(result.changes).toEqual([]);
        });

        it('FR-007: images added counts images with a kept device polygon that had none in the account', () => {
            const local = copy({
                images: [image('NEW'), image('SHARED')],
                polygons: [polygon('d1', { imageId: 'NEW' }), polygon('d2', { imageId: 'SHARED' })],
            });
            const account = copy({ images: [image('SHARED')], polygons: [polygon('a1', { imageId: 'SHARED' })] });
            expect(combine(local, account, 0, LIMITS).summary.imagesAdded).toBe(1);
        });
    });

    describe('clocks (FR-014, ADR-0009)', () => {
        it('FR-014: the device’s times are rebased onto the server’s clock before they are compared', () => {
            // The device is an hour slow: its "later" phrase is the later one once rebased.
            const hour = 3_600_000;
            const limits = { ...LIMITS, maxPhrases: 1 };
            const local = copy({ phrases: [phrase('device', { lastUsedAt: T0 - hour + 5 })] });
            const account = copy({ phrases: [phrase('account', { lastUsedAt: T0 })] });
            const result = combine(local, account, hour, limits);
            expect(result.snapshot.phrases.map(p => p.phrase)).toEqual(['device']);
            expect(result.snapshot.phrases[0]?.lastUsedAt).toBe(T0 + 5);
        });

        it('ADR-0009: the copy speaks the server’s clock, the changes the device’s — the server rebases every pushed time', () => {
            const offset = 60_000;
            const local = copy({
                phrases: [phrase('moon', { firstUsedAt: T0, lastUsedAt: T0 + 1 })],
                images: [image('PIA1')],
                polygons: [polygon('d1', { createdAt: T0, changedAt: T0 + 2 })],
            });
            const result = combine(local, copy(), offset, LIMITS);
            expect(result.snapshot.phrases[0]).toMatchObject({ firstUsedAt: T0 + offset, lastUsedAt: T0 + 1 + offset });
            expect(result.snapshot.polygons[0]).toMatchObject({ createdAt: T0 + offset, changedAt: T0 + 2 + offset });
            expect(result.changes).toEqual(
                expect.arrayContaining([
                    { op: 'phrase.put', phrase: expect.objectContaining({ firstUsedAt: T0, lastUsedAt: T0 + 1 }) },
                    expect.objectContaining({
                        op: 'polygon.put',
                        polygon: expect.objectContaining({ createdAt: T0, changedAt: T0 + 2 }),
                    }),
                ]),
            );
        });

        it('FR-006, FR-026: a device polygon saved before sync changed last when it was created', () => {
            const { changedAt: _changedAt, ...legacy } = polygon('d1', { createdAt: T0 - 7 });
            const result = combine(copy({ images: [image('PIA1')], polygons: [legacy] }), copy(), 0, LIMITS);
            expect(result.snapshot.polygons[0]?.changedAt).toBe(T0 - 7);
        });
    });

    it('SC-002: 100 phrases and 50 annotated images into an account with other data lose only what the caps drop, all named', () => {
        const local = copy({
            phrases: Array.from({ length: 100 }, (_, i) => phrase(`device ${i}`, { lastUsedAt: T0 + i * 2 })),
            images: Array.from({ length: 50 }, (_, i) => image(`IMG${i}`, { title: `Image ${i}` })),
            polygons: Array.from({ length: 50 }, (_image, i) =>
                Array.from({ length: 12 }, (_polygon, j) =>
                    polygon(`d${i}-${j}`, { imageId: `IMG${i}`, order: j, changedAt: T0 + j }),
                ),
            ).flat(),
        });
        const account = copy({
            phrases: Array.from({ length: 30 }, (_, i) => phrase(`account ${i}`, { lastUsedAt: T0 + i * 2 + 1 })),
            images: Array.from({ length: 10 }, (_, i) => image(`IMG${i}`)),
            polygons: Array.from({ length: 10 }, (_image, i) =>
                Array.from({ length: 12 }, (_polygon, j) =>
                    polygon(`a${i}-${j}`, { imageId: `IMG${i}`, order: j, changedAt: T0 + j }),
                ),
            ).flat(),
        });

        const result = combine(local, account, 0, LIMITS);

        expect(result.snapshot.phrases).toHaveLength(100);
        const keptPhrases = new Set(result.snapshot.phrases.map(p => p.phrase));
        const allPhrases = [...local.phrases, ...account.phrases].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
        expect([...keptPhrases].sort()).toEqual(
            allPhrases
                .slice(0, 100)
                .map(p => p.phrase)
                .sort(),
        );

        const perImage = new Map<string, number>();
        for (const p of result.snapshot.polygons) perImage.set(p.imageId, (perImage.get(p.imageId) ?? 0) + 1);
        for (let i = 0; i < 50; i++) expect(perImage.get(`IMG${i}`)).toBe(i < 10 ? 20 : 12);
        expect(result.snapshot.polygons).toHaveLength(10 * 20 + 40 * 12);
        expect(result.summary.trimmed.map(t => t.title).sort()).toEqual(
            Array.from({ length: 10 }, (_, i) => `Image ${i}`).sort(),
        );
        expect(result.summary.imagesAdded).toBe(40);
    });
});

describe('combinedMadeAt (sync decision, HANDOFF → Deviations T423)', () => {
    const NOW = T0 + 60_000;
    const OFFSET = 5_000; // the server's clock is 5 s ahead of the device's
    const account: TrackedSnapshot = {
        phrases: [phrase('mars', { lastUsedAt: T0 + 7_000 })],
        images: [image('PIA1')],
        polygons: [polygon('a1', { changedAt: T0 + 9_000 })],
    };
    const put = combine(
        { phrases: [phrase('moon', { lastUsedAt: T0 - 1_000 })], images: [], polygons: [] },
        { phrases: [], images: [], polygons: [] },
        0,
        LIMITS,
    ).changes[0];

    it('FR-012: a phrase or polygon the device sends was changed when the user last used it, not at sign-in', () => {
        if (!put) throw new Error('no change');
        expect(combinedMadeAt(put, account, OFFSET, NOW)).toBe(T0 - 1_000);
        const polygonPut: LocalChange = {
            op: 'polygon.put',
            polygon: { ...polygon('d1', { changedAt: T0 - 2_000 }), changedAt: T0 - 2_000 },
            image: { id: 'PIA1', frameWidth: 800, frameHeight: 600 },
        };
        expect(combinedMadeAt(polygonPut, account, OFFSET, NOW)).toBe(T0 - 2_000);
    });

    it("FR-006: an account item the caps drop is removed at its own last change, on the device's clock", () => {
        expect(combinedMadeAt({ op: 'phrase.remove', phrase: 'mars' }, account, OFFSET, NOW)).toBe(T0 + 2_000);
        expect(combinedMadeAt({ op: 'polygon.remove', polygonId: 'a1', imageId: 'PIA1' }, account, OFFSET, NOW)).toBe(
            T0 + 4_000,
        );
    });

    it('an image title has no time of its own, and nothing is later than now', () => {
        expect(
            combinedMadeAt(
                { op: 'image.put', image: { id: 'PIA1', frameWidth: 800, frameHeight: 600 } },
                account,
                OFFSET,
                NOW,
            ),
        ).toBe(NOW);
        expect(combinedMadeAt({ op: 'phrase.remove', phrase: 'unknown' }, account, OFFSET, NOW)).toBe(NOW);
        const future: LocalChange = { op: 'phrase.put', phrase: { ...phrase('soon'), lastUsedAt: NOW + 10 } };
        expect(combinedMadeAt(future, account, OFFSET, NOW)).toBe(NOW);
    });
});
