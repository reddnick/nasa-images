import { z } from 'zod';

import { ASSET_FILE_NAME_SHAPE, FILE_NAME_MAX_LENGTH, NASA_ID_MAX_LENGTH } from './image-assets.constants.js';

/** C0 controls, DEL and C1 controls — never part of a NASA id or a file name. */
function hasControlCharacter(value: string): boolean {
    for (const char of value) {
        const code = char.codePointAt(0) ?? 0;
        if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
    }
    return false;
}

/**
 * One path segment of the upstream URL: no separator, no parent or current
 * directory step, so the built path can only be `/image/<nasaId>/<fileName>`
 * (the service checks the built URL again).
 */
const nasaIdSchema = z
    .string()
    .min(1, 'Enter a NASA id.')
    .max(NASA_ID_MAX_LENGTH, `Use at most ${NASA_ID_MAX_LENGTH} characters.`)
    .refine(value => !value.includes('/') && !value.includes('\\'), 'A NASA id has no slash or backslash.')
    .refine(value => !value.includes('..') && value !== '.', 'A NASA id is not a directory step.')
    .refine(value => !hasControlCharacter(value), 'A NASA id has no control characters.');

const fileNameSchema = z
    .string()
    .max(FILE_NAME_MAX_LENGTH, `Use at most ${FILE_NAME_MAX_LENGTH} characters.`)
    .regex(ASSET_FILE_NAME_SHAPE, 'Name an image asset: <name>~thumb|small|medium|large|orig.jpg|jpeg|png|gif.')
    .refine(value => !hasControlCharacter(value), 'A file name has no control characters.');

/** FR-011: `GET /api/v1/image-assets/:nasaId/:fileName` — the client names an asset, never a host or a URL. */
export const imageAssetParamsSchema = z.strictObject({
    nasaId: nasaIdSchema,
    fileName: fileNameSchema,
});
export type ImageAssetParamsInput = z.infer<typeof imageAssetParamsSchema>;
