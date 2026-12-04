import { toSearchBatch, toSearchResult } from './nasa-images.mapper';
import { NasaItem, nasaSearchResponseSchema } from './nasa-images.schemas';

const ASSETS = 'https://images-assets.nasa.gov/image';

function item(overrides: Partial<NasaItem> = {}): NasaItem {
    return {
        data: [
            { nasa_id: 'PIA12235', title: 'Nearside of the Moon', date_created: '2009-09-24T18:00:22Z', center: 'JPL' },
        ],
        links: [
            { href: `${ASSETS}/PIA12235/PIA12235~thumb.jpg`, rel: 'preview', render: 'image', width: 640, height: 640 },
            {
                href: `${ASSETS}/PIA12235/PIA12235~orig.jpg`,
                rel: 'canonical',
                render: 'image',
                width: 800,
                height: 800,
            },
        ],
        ...overrides,
    };
}

describe('toSearchResult', () => {
    it('FR-022: maps id, title, date and centre from the first data entry', () => {
        expect(toSearchResult(item())).toMatchObject({
            id: 'PIA12235',
            title: 'Nearside of the Moon',
            dateCreated: '2009-09-24T18:00:22Z',
            center: 'JPL',
        });
    });

    it('FR-022: a missing centre becomes null, not undefined', () => {
        const result = toSearchResult(
            item({ data: [{ nasa_id: 'x', title: 't', date_created: '2020-01-01T00:00:00Z' }] }),
        );
        expect(result?.center).toBeNull();
    });

    it('FR-016: the thumbnail is the preview link', () => {
        expect(toSearchResult(item())?.thumbnailUrl).toBe(`${ASSETS}/PIA12235/PIA12235~thumb.jpg`);
    });

    it('FR-016: a missing preview leaves the thumbnail null so the row shows a placeholder', () => {
        const result = toSearchResult(item({ links: [{ href: `${ASSETS}/x/x~orig.jpg`, rel: 'canonical' }] }));
        expect(result?.thumbnailUrl).toBeNull();
    });

    it('FR-023: the viewer image prefers medium, then large, then small, then orig', () => {
        const links = (variants: string[]): NasaItem['links'] =>
            variants.map(v => ({
                href: `${ASSETS}/x/x~${v}.jpg`,
                rel: v === 'orig' ? 'canonical' : 'alternate',
                width: 100,
                height: 50,
            }));
        expect(toSearchResult(item({ links: links(['orig', 'small', 'large', 'medium']) }))?.image?.url).toContain(
            '~medium',
        );
        expect(toSearchResult(item({ links: links(['orig', 'small', 'large']) }))?.image?.url).toContain('~large');
        expect(toSearchResult(item({ links: links(['orig', 'small']) }))?.image?.url).toContain('~small');
        expect(toSearchResult(item({ links: links(['orig']) }))?.image?.url).toContain('~orig');
    });

    it('FR-023: the chosen image carries the pixel dimensions of its link', () => {
        expect(toSearchResult(item())?.image).toEqual({
            url: `${ASSETS}/PIA12235/PIA12235~orig.jpg`,
            width: 800,
            height: 800,
            aspect: 1,
        });
    });

    it('FR-023: dimensions missing on every link become null (the viewer falls back to 4:3)', () => {
        const result = toSearchResult(item({ links: [{ href: `${ASSETS}/x/x~medium.jpg`, rel: 'alternate' }] }));
        expect(result?.image).toEqual({ url: `${ASSETS}/x/x~medium.jpg`, width: null, height: null, aspect: null });
    });

    it('FR-002 (changed 2026-12-03): preview dimensions count as known — the image takes its proportions from the preview when its own link has none', () => {
        const result = toSearchResult(
            item({
                links: [
                    { href: `${ASSETS}/x/x~thumb.jpg`, rel: 'preview', width: 423, height: 486 },
                    { href: `${ASSETS}/x/x~medium.jpg`, rel: 'alternate' },
                ],
            }),
        );
        expect(result?.image).toEqual({
            url: `${ASSETS}/x/x~medium.jpg`,
            width: null,
            height: null,
            aspect: 423 / 486,
        });
    });

    it('FR-002 (changed 2026-12-03): the chosen link keeps its own proportions when it has dimensions', () => {
        const result = toSearchResult(
            item({
                links: [
                    { href: `${ASSETS}/x/x~thumb.jpg`, rel: 'preview', width: 100, height: 100 },
                    { href: `${ASSETS}/x/x~medium.jpg`, rel: 'alternate', width: 640, height: 480 },
                ],
            }),
        );
        expect(result?.image).toEqual({ url: `${ASSETS}/x/x~medium.jpg`, width: 640, height: 480, aspect: 640 / 480 });
    });

    it('FR-002 (changed 2026-12-03): any other sized link gives the proportions, the largest first', () => {
        const result = toSearchResult(
            item({
                links: [
                    { href: `${ASSETS}/x/x~thumb.jpg`, rel: 'preview', width: 41, height: 30 },
                    { href: `${ASSETS}/x/x~medium.jpg`, rel: 'alternate' },
                    { href: `${ASSETS}/x/x~orig.jpg`, rel: 'canonical', width: 4000, height: 3001 },
                ],
            }),
        );
        expect(result?.image?.aspect).toBe(4000 / 3001);
    });

    it('FR-023: no image link at all leaves image null', () => {
        expect(toSearchResult(item({ links: [] }))?.image).toBeNull();
        expect(toSearchResult(item({ links: undefined }))?.image).toBeNull();
    });

    it('FR-016: spaces in asset URLs are encoded', () => {
        const result = toSearchResult(
            item({ links: [{ href: `${ASSETS}/Moon to Mars/Moon to Mars~thumb.jpg`, rel: 'preview' }] }),
        );
        expect(result?.thumbnailUrl).toBe(`${ASSETS}/Moon%20to%20Mars/Moon%20to%20Mars~thumb.jpg`);
    });

    it('FR-016: a link outside the NASA asset host is rejected', () => {
        const result = toSearchResult(
            item({
                links: [
                    { href: 'https://evil.example/x~thumb.jpg', rel: 'preview' },
                    { href: 'javascript:alert(1)//~medium.jpg', rel: 'alternate' },
                ],
            }),
        );
        expect(result?.thumbnailUrl).toBeNull();
        expect(result?.image).toBeNull();
    });

    it('FR-022: an item without data cannot be a row', () => {
        expect(toSearchResult(item({ data: [] }))).toBeNull();
    });
});

describe('toSearchBatch', () => {
    const response = (items: unknown[], total = items.length): unknown => ({
        collection: { version: '1.1', href: 'x', metadata: { total_hits: total }, items },
    });

    it('FR-008: keeps the source order and the total number of matches', () => {
        const parsed = nasaSearchResponseSchema.parse(
            response([item(), item({ data: [{ nasa_id: 'B', title: 'b', date_created: 'd' }] })], 20_299),
        );
        const { batch } = toSearchBatch(parsed, 'moon', 3);
        expect(batch).toMatchObject({ phrase: 'moon', page: 3, total: 20_299 });
        expect(batch.results.map(r => r.id)).toEqual(['PIA12235', 'B']);
    });

    it('FR-008: a malformed item is dropped, the rest of the batch survives', () => {
        const parsed = nasaSearchResponseSchema.parse(
            response([{ data: [{ title: 'no id' }] }, item(), { nonsense: true }]),
        );
        const { batch, dropped } = toSearchBatch(parsed, 'moon', 1);
        expect(batch.results.map(r => r.id)).toEqual(['PIA12235']);
        expect(dropped).toBe(2);
    });

    it('FR-008: the envelope itself must have the total and the items', () => {
        expect(nasaSearchResponseSchema.safeParse({ collection: { items: [] } }).success).toBe(false);
        expect(
            nasaSearchResponseSchema.safeParse({ reason: 'Maximum number of search results have been displayed.' })
                .success,
        ).toBe(false);
    });
});
