import { TestBed } from '@angular/core/testing';
import { NEVER, Subject } from 'rxjs';

import { ANNOTATIONS_CONFIG, DEFAULT_ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage, StorageChange } from '../../../core/storage/browser-storage';

import { AnnotatedImage, Polygon } from './annotation.models';
import { AnnotationsStorage } from './annotations-storage';

const KEY = 'test.annotations.v1';

const IMAGE: AnnotatedImage = { id: 'PIA12235', frameWidth: 859, frameHeight: 1280 };

function polygon(overrides: Partial<Polygon> = {}): Polygon {
    return {
        id: 'p1',
        imageId: IMAGE.id,
        vertices: [
            { x: 120, y: 80 },
            { x: 300, y: 90 },
            { x: 210, y: 260 },
        ],
        rotation: 0.26,
        colorIndex: 0,
        order: 0,
        createdAt: 1764766800000,
        changedAt: 1764766900000,
        ...overrides,
    };
}

describe('AnnotationsStorage', () => {
    let stored: Map<string, string>;
    let storage: AnnotationsStorage;
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
    let changes$: Subject<StorageChange>;

    beforeEach(() => {
        stored = new Map();
        changes$ = new Subject<StorageChange>();
        logger = { warn: vi.fn(), error: vi.fn() };
        const browserStorage: Pick<BrowserStorage, 'get' | 'set' | 'remove' | 'changes'> = {
            get: key => stored.get(key) ?? null,
            set: (key, value) => {
                stored.set(key, value);
                return true;
            },
            remove: key => {
                stored.delete(key);
            },
            changes: key => (key === KEY ? changes$ : NEVER),
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: BrowserStorage, useValue: browserStorage },
                { provide: AppLogger, useValue: logger },
                { provide: ANNOTATIONS_CONFIG, useValue: { ...DEFAULT_ANNOTATIONS_CONFIG, storageKey: KEY } },
            ],
        });
        storage = TestBed.inject(AnnotationsStorage);
    });

    function store(document: unknown): void {
        stored.set(KEY, typeof document === 'string' ? document : JSON.stringify(document));
    }

    it('FR-016: an empty storage loads as an empty snapshot without a warning', () => {
        expect(storage.load()).toEqual({ images: [], polygons: [] });
        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('FR-016: save() then load() round-trips images and polygons under the configured key', () => {
        const snapshot = { images: [IMAGE], polygons: [polygon(), polygon({ id: 'p2', order: 1, colorIndex: 1 })] };
        storage.save(snapshot);
        expect(stored.has(KEY)).toBe(true);
        expect(storage.load()).toEqual(snapshot);
    });

    it('sync FR-017: a document kept aside reads by the same rules as the stored one', () => {
        const snapshot = { images: [IMAGE], polygons: [polygon()] };
        storage.save(snapshot);
        const document = stored.get(KEY) ?? null;
        stored.clear();
        expect(storage.read(document)).toEqual(snapshot);
        expect(storage.read(null)).toEqual({ images: [], polygons: [] });
    });

    it('FR-016: the document carries the shape version so an older shape can be told apart', () => {
        storage.save({ images: [IMAGE], polygons: [polygon()] });
        expect(JSON.parse(stored.get(KEY) ?? '{}')).toMatchObject({ version: 1 });
    });

    it('FR-015: a polygon comes back exactly as it was left — vertices, colour, angle, order', () => {
        const drawn = polygon({ rotation: -1.2, colorIndex: 3, order: 7 });
        storage.save({ images: [IMAGE], polygons: [drawn] });
        expect(storage.load().polygons[0]).toEqual(drawn);
    });

    it('FR-014: a polygon stays keyed by the identity of its image', () => {
        const other: AnnotatedImage = { id: 'PIA00001', frameWidth: 400, frameHeight: 300 };
        storage.save({ images: [IMAGE, other], polygons: [polygon(), polygon({ id: 'p2', imageId: other.id })] });
        const { polygons } = storage.load();
        expect(polygons.map(p => p.imageId)).toEqual([IMAGE.id, other.id]);
    });

    it('FR-017: unreadable JSON loads as an empty snapshot with one warning', () => {
        store('{not json');
        expect(storage.load()).toEqual({ images: [], polygons: [] });
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-017: a document of another version is discarded as a whole', () => {
        store({ version: 2, images: [IMAGE], polygons: [polygon()] });
        expect(storage.load()).toEqual({ images: [], polygons: [] });
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-017: an envelope of the wrong shape is discarded as a whole', () => {
        store({ version: 1, polygons: 'nope' });
        expect(storage.load()).toEqual({ images: [], polygons: [] });
        store([IMAGE]);
        expect(storage.load()).toEqual({ images: [], polygons: [] });
    });

    it('FR-017: a polygon with fewer than three or more than fifty vertices is dropped on its own', () => {
        const two = polygon({ id: 'two', vertices: polygon().vertices.slice(0, 2) });
        const many = polygon({ id: 'many', vertices: Array.from({ length: 51 }, (_, i) => ({ x: i, y: i })) });
        const fifty = polygon({ id: 'fifty', vertices: Array.from({ length: 50 }, (_, i) => ({ x: i, y: i })) });
        store({ version: 1, images: [IMAGE], polygons: [two, polygon(), many, fifty] });
        expect(storage.load().polygons.map(p => p.id)).toEqual(['p1', 'fifty']);
        expect(logger.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ dropped: 2 }));
    });

    it('FR-017: a polygon with a missing or malformed field is dropped on its own', () => {
        const { rotation: _rotation, ...withoutRotation } = polygon({ id: 'no-rotation' });
        store({
            version: 1,
            images: [IMAGE],
            polygons: [
                withoutRotation,
                polygon({ id: 'bad-vertex', vertices: [{ x: 1, y: 2 }, { x: 'a' }, { x: 3, y: 4 }] as never }),
                polygon({ id: 'bad-order', order: -1 }),
                polygon({ id: 'bad-colour', colorIndex: 1.5 }),
                'not even an object',
                polygon(),
            ],
        });
        expect(storage.load().polygons.map(p => p.id)).toEqual(['p1']);
    });

    it('FR-017: a polygon whose image is unknown is dropped', () => {
        store({ version: 1, images: [IMAGE], polygons: [polygon({ id: 'orphan', imageId: 'GONE' }), polygon()] });
        expect(storage.load().polygons.map(p => p.id)).toEqual(['p1']);
        expect(logger.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ dropped: 1 }));
    });

    it('FR-017: an invalid image entry is dropped together with its polygons', () => {
        const broken = { id: 'BROKEN', frameWidth: 0, frameHeight: 300 };
        store({
            version: 1,
            images: [broken, IMAGE, { id: '' }],
            polygons: [polygon({ id: 'of-broken', imageId: 'BROKEN' }), polygon()],
        });
        const snapshot = storage.load();
        expect(snapshot.images).toEqual([IMAGE]);
        expect(snapshot.polygons.map(p => p.id)).toEqual(['p1']);
    });

    it('QA 2026-12-07 re-test SPEC-GAP, FR-017 (changed 2026-12-07): an empty or blank title is no title — the image and its polygons stay', () => {
        store({
            version: 1,
            images: [
                { ...IMAGE, title: '' },
                { ...IMAGE, id: 'PIA2', title: '  ' },
            ],
            polygons: [polygon(), polygon({ id: 'p2', order: 1 }), polygon({ id: 'p3', imageId: 'PIA2' })],
        });
        const snapshot = storage.load();
        expect(snapshot.images).toEqual([IMAGE, { ...IMAGE, id: 'PIA2' }]);
        expect(snapshot.polygons.map(p => p.id)).toEqual(['p1', 'p2', 'p3']);
        expect(logger.warn).not.toHaveBeenCalled();
    });

    it('FR-017: unknown fields are stripped so what loads is exactly the model', () => {
        store({ version: 1, images: [{ ...IMAGE, extra: 1 }], polygons: [{ ...polygon(), extra: true }], extra: [] });
        expect(storage.load()).toEqual({ images: [IMAGE], polygons: [polygon()] });
    });

    it('FR-016 (review of the history, 2026-12-03): saving never throws and reports whether the profile got it', () => {
        expect(storage.save({ images: [IMAGE], polygons: [polygon()] })).toBe(true);
        const circular: { self?: unknown } = {};
        circular.self = circular;
        const broken = { images: [IMAGE], polygons: [{ ...polygon(), vertices: [circular] }] } as never;
        expect(() => storage.save(broken)).not.toThrow();
        expect(storage.save(broken)).toBe(false);
        expect(logger.warn).toHaveBeenCalled();
    });

    it("FR-016: another tab's change to the saved annotations is reported", () => {
        const changed = vi.fn();
        storage.changes().subscribe(changed);
        changes$.next('written');
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it('FR-011, FR-017 (review): an image over the polygon limit keeps its top polygons; the rest is dropped and counted', () => {
        const many = Array.from({ length: DEFAULT_ANNOTATIONS_CONFIG.maxPolygonsPerImage + 5 }, (_, i) =>
            polygon({ id: `p${i}`, order: i }),
        );
        store({ version: 1, images: [IMAGE], polygons: many });
        const loaded = storage.load().polygons;
        expect(loaded).toHaveLength(DEFAULT_ANNOTATIONS_CONFIG.maxPolygonsPerImage);
        expect(loaded.map(p => p.order)).not.toContain(0);
        expect(loaded.map(p => p.order)).toContain(DEFAULT_ANNOTATIONS_CONFIG.maxPolygonsPerImage + 4);
        expect(logger.warn).toHaveBeenCalled();
    });

    it('FR-017 (review): ids that are object-prototype names are refused, so they never become entity keys', () => {
        store({
            version: 1,
            images: [IMAGE, { ...IMAGE, id: '__proto__' }, { ...IMAGE, id: 'constructor' }],
            polygons: [polygon(), polygon({ id: '__proto__' }), polygon({ id: 'x', imageId: 'prototype' })],
        });
        const snapshot = storage.load();
        expect(snapshot.images.map(i => i.id)).toEqual([IMAGE.id]);
        expect(snapshot.polygons.map(p => p.id)).toEqual(['p1']);
    });

    it('FR-017 (review): a frame under one pixel is refused, so the scale can never become infinite', () => {
        store({ version: 1, images: [{ ...IMAGE, frameWidth: 1e-9 }], polygons: [polygon()] });
        expect(storage.load()).toEqual({ images: [], polygons: [] });
    });

    it('sync FR-026: data saved before sync loads — a polygon without its change time changed when it was created', () => {
        const { changedAt: _changedAt, ...old } = polygon();
        store({ version: 1, images: [IMAGE], polygons: [old] });
        expect(storage.load().polygons).toEqual([{ ...old, changedAt: old.createdAt }]);
        expect(logger.warn).not.toHaveBeenCalled();
    });

    it("sync FR-007: an image's title and a polygon's change time round-trip", () => {
        const titled: AnnotatedImage = { ...IMAGE, title: 'Gale crater' };
        storage.save({ images: [titled], polygons: [polygon()] });
        expect(storage.load()).toEqual({ images: [titled], polygons: [polygon()] });
    });
});
