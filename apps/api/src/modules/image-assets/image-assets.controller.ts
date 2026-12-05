import { Controller, Get, Header, Ip, Param, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';

import { IMAGE_ASSET_CACHE_CONTROL } from './image-assets.constants.js';
import { ApiImageAsset } from './image-assets.openapi.js';
import { type ImageAssetParamsInput, imageAssetParamsSchema } from './image-assets.schemas.js';
import { ImageAssetsService } from './image-assets.service.js';

/**
 * The image proxy (platform/pwa plan «API contract», ADR-0012): used by the
 * web only to save an image for offline use. No auth — public content —
 * behind the general throttle and its own per-IP limit.
 */
@ApiTags('image-assets')
@Controller('image-assets')
export class ImageAssetsController {
    constructor(private readonly imageAssets: ImageAssetsService) {}

    @Get(':nasaId/:fileName')
    // Only the 200 carries it; an error keeps the API's `no-store`.
    @Header('Cache-Control', IMAGE_ASSET_CACHE_CONTROL)
    @ApiImageAsset()
    async get(
        @Param({ schema: imageAssetParamsSchema }) params: ImageAssetParamsInput,
        @Ip() ip: string | undefined,
    ): Promise<StreamableFile> {
        const asset = await this.imageAssets.fetch(params, ip ?? 'unknown');
        return new StreamableFile(asset.bytes, { type: asset.contentType, length: asset.bytes.byteLength });
    }
}
