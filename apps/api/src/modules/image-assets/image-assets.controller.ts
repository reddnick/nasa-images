import { Controller, Get, Ip, Param, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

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
    @ApiImageAsset()
    async get(
        @Param({ schema: imageAssetParamsSchema }) params: ImageAssetParamsInput,
        @Ip() ip: string | undefined,
        @Res({ passthrough: true }) res: Response,
    ): Promise<StreamableFile> {
        const asset = await this.imageAssets.fetch(params, ip ?? 'unknown');
        // Set here, once the image is in hand: `@Header` is applied to errors too, and an error must keep the
        // API's `no-store` rather than be cached for a day.
        res.setHeader('Cache-Control', IMAGE_ASSET_CACHE_CONTROL);
        return new StreamableFile(asset.bytes, { type: asset.contentType, length: asset.bytes.byteLength });
    }
}
