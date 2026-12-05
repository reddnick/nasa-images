// Public entry of the image-assets domain — other domains import only from here.
export { IMAGE_ASSETS_LIMIT } from './image-assets.constants.js';
export { ImageAssetsModule } from './image-assets.module.js';
/** The upstream boundary — e2e tests replace it, so they never reach NASA. */
export { type AssetFetchResult, NasaAssetSource } from './nasa-asset-source.js';
