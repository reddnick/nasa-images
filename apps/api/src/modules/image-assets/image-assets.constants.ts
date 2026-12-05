// Product rules of the image proxy (platform/pwa plan «API contract») — constants, not env.

/** A NASA id is 1 to 200 characters once decoded. */
export const NASA_ID_MAX_LENGTH = 200;

/** An asset file name is at most 250 characters. */
export const FILE_NAME_MAX_LENGTH = 250;

/** `thumb` → `[tT][hH][uU][mM][bB]`: matches the word in any case without a regex flag. */
function anyCase(word: string): string {
    return [...word].map(char => `[${char.toLowerCase()}${char.toUpperCase()}]`).join('');
}

const ASSET_VARIANTS = ['thumb', 'small', 'medium', 'large', 'orig'] as const;
const ASSET_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif'] as const;

/**
 * `<anything without a slash>~<variant>.<image extension>`: the asset
 * variants NASA publishes, images only, in any case. The case is spelled out
 * rather than given as the `i` flag because the published OpenAPI pattern
 * carries the source alone (review 2026-12-05): this way the docs accept
 * exactly what the route does.
 */
export const ASSET_FILE_NAME_SHAPE = new RegExp(
    `^[^/\\\\]+~(${ASSET_VARIANTS.map(anyCase).join('|')})\\.(${ASSET_EXTENSIONS.map(anyCase).join('|')})$`,
);

/**
 * Q2 (ADR-0012): the only hosts the proxy ever fetches from — a product
 * rule, so a constant and not env. The client never sends a host; a new
 * NASA asset host is a code change and a review, by design.
 */
export const NASA_ASSET_ORIGINS = ['https://images-assets.nasa.gov'] as const;
export type NasaAssetOrigin = (typeof NASA_ASSET_ORIGINS)[number];

/** Injection token of the `ImageAssetFetchLimits` — `IMAGE_ASSETS_TIMEOUT_MS` and `IMAGE_ASSETS_MAX_BYTES` (env). */
export const IMAGE_ASSET_FETCH_LIMITS = Symbol('IMAGE_ASSET_FETCH_LIMITS');

/** FR-011: the image types the proxy passes on, by the extension family of the file name. */
export const IMAGE_TYPE_BY_EXTENSION = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
} as const;
export type ImageAssetType = (typeof IMAGE_TYPE_BY_EXTENSION)[keyof typeof IMAGE_TYPE_BY_EXTENSION];

/** FR-011: image saves are counted per source IP over this sliding window. */
export const IMAGE_ASSETS_WINDOW_MS = 60_000;

/** Injection token of the image saves one IP may make per window — `IMAGE_ASSETS_PER_MINUTE` (env). */
export const IMAGE_ASSETS_LIMIT = Symbol('IMAGE_ASSETS_LIMIT');

/** FR-011: NASA asset URLs never change content, so a saved answer may be reused for a day as is. */
export const IMAGE_ASSET_CACHE_CONTROL = 'public, max-age=86400, immutable';

/** Injection token of the `InFlightLimits` — `IMAGE_ASSETS_MAX_IN_FLIGHT` and `…_PER_IP` (env). */
export const IMAGE_ASSET_IN_FLIGHT_LIMITS = Symbol('IMAGE_ASSET_IN_FLIGHT_LIMITS');

/** A save refused for fetches in flight is retried this soon: a fetch ends within seconds or its timeout. */
export const IN_FLIGHT_RETRY_AFTER_SECONDS = 2;
