// Product rules of the image proxy (platform/pwa plan «API contract») — constants, not env.

/** A NASA id is 1 to 200 characters once decoded. */
export const NASA_ID_MAX_LENGTH = 200;

/** An asset file name is at most 250 characters. */
export const FILE_NAME_MAX_LENGTH = 250;

/** `<anything without a slash>~<variant>.<image extension>`: the asset variants NASA publishes, images only. */
export const ASSET_FILE_NAME_SHAPE = /^[^/\\]+~(thumb|small|medium|large|orig)\.(jpe?g|png|gif)$/i;
