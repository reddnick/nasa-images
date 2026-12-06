import { ASSET_FILE_NAME_SHAPE } from './image-assets.constants.js';
import { imageAssetParamsSchema } from './image-assets.schemas.js';

const NASA_ID = 'PIA12235';
const FILE_NAME = 'PIA12235~thumb.jpg';

/** The paths of the fields a parse refused. */
function refusedFields(params: Record<string, unknown>): string[] {
    const result = imageAssetParamsSchema.safeParse(params);
    return (result.error?.issues ?? []).map(issue => issue.path.join('.'));
}

describe('imageAssetParamsSchema', () => {
    it('FR-011: accepts a NASA id and the file name of one of its assets', () => {
        expect(imageAssetParamsSchema.parse({ nasaId: NASA_ID, fileName: FILE_NAME })).toEqual({
            nasaId: NASA_ID,
            fileName: FILE_NAME,
        });
    });

    it('FR-011: accepts a NASA id with spaces, as NASA ids may have them', () => {
        const nasaId = 'Apollo 11 Mission image - View of Moon';

        expect(refusedFields({ nasaId, fileName: `${nasaId}~small.png` })).toEqual([]);
    });

    it.each([
        'PIA12235~thumb.jpg',
        'PIA12235~small.jpeg',
        'PIA12235~medium.png',
        'PIA12235~large.gif',
        'PIA12235~orig.JPG',
        'a b~ORIG.Jpeg',
    ])('FR-011: accepts the asset file name %j', fileName => {
        expect(refusedFields({ nasaId: NASA_ID, fileName })).toEqual([]);
    });

    it.each([
        ['no variant', 'PIA12235.jpg'],
        ['an unknown variant', 'PIA12235~preview.jpg'],
        ['a type that is not an image', 'PIA12235~orig.tif'],
        ['metadata, not an image', 'metadata.json'],
        ['a video', 'PIA12235~orig.mp4'],
        ['a caption file', 'PIA12235~orig.srt'],
        ['a suffix after the extension', 'PIA12235~thumb.jpg.exe'],
        ['nothing before the variant', '~thumb.jpg'],
        ['a slash', '../x~thumb.jpg'],
        ['a backslash', '..\\x~thumb.jpg'],
        ['a newline', 'PIA12235\n~thumb.jpg'],
        ['a NUL', 'PIA12235\u0000~thumb.jpg'],
        ['a DEL', 'PIA12235\u007f~thumb.jpg'],
        ['nothing at all', ''],
    ])('FR-011: refuses a file name with %s', (_case, fileName) => {
        expect(refusedFields({ nasaId: NASA_ID, fileName })).toEqual(['fileName']);
    });

    it('FR-011: a file name is at most 250 characters', () => {
        const fits = `${'a'.repeat(240)}~thumb.jpg`;
        const over = `${'a'.repeat(241)}~thumb.jpg`;

        expect(fits).toHaveLength(250);
        expect(refusedFields({ nasaId: NASA_ID, fileName: fits })).toEqual([]);
        expect(refusedFields({ nasaId: NASA_ID, fileName: over })).toEqual(['fileName']);
    });

    it.each([
        ['nothing at all', ''],
        ['a slash', 'a/b'],
        ['a backslash', 'a\\b'],
        ['a parent step', '..'],
        ['a parent step inside', 'a..b'],
        ['a current-directory step', '.'],
        ['a newline', 'PIA\n12235'],
        ['a tab', 'PIA\t12235'],
        ['a NUL', 'PIA\u000012235'],
        ['a DEL', 'PIA\u007f12235'],
        ['a C1 control character', 'PIA\u008512235'],
    ])('FR-011: refuses a NASA id with %s', (_case, nasaId) => {
        expect(refusedFields({ nasaId, fileName: FILE_NAME })).toEqual(['nasaId']);
    });

    it('FR-011: a NASA id is 1 to 200 characters', () => {
        expect(refusedFields({ nasaId: 'a', fileName: FILE_NAME })).toEqual([]);
        expect(refusedFields({ nasaId: 'a'.repeat(200), fileName: FILE_NAME })).toEqual([]);
        expect(refusedFields({ nasaId: 'a'.repeat(201), fileName: FILE_NAME })).toEqual(['nasaId']);
    });

    it('FR-011: names both fields when both are wrong, and refuses a missing one', () => {
        expect(refusedFields({ nasaId: '..', fileName: 'x' }).sort()).toEqual(['fileName', 'nasaId']);
        expect(refusedFields({ nasaId: NASA_ID })).toEqual(['fileName']);
    });

    it('review 2026-12-05: the file-name pattern needs no regex flag, so its source alone — what Swagger publishes — says what is accepted', () => {
        expect(ASSET_FILE_NAME_SHAPE.flags).toBe('');
        expect(ASSET_FILE_NAME_SHAPE.test('PIA1~ORIG.JPG')).toBe(true);
        expect(ASSET_FILE_NAME_SHAPE.test('PIA1~tHuMb.JpEg')).toBe(true);
        expect(new RegExp(ASSET_FILE_NAME_SHAPE.source).test('x~Small.PNG')).toBe(true);
    });
});
