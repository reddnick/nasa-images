import { Module } from '@nestjs/common';

import { AppConfig } from '../../config/app.config.js';

import { ImageAssetFetchSlots, type InFlightLimits } from './image-asset-fetch-slots.js';
import { ImageAssetLimiter } from './image-asset-limiter.js';
import {
    IMAGE_ASSET_FETCH_LIMITS,
    IMAGE_ASSET_IN_FLIGHT_LIMITS,
    IMAGE_ASSETS_LIMIT,
} from './image-assets.constants.js';
import { ImageAssetsController } from './image-assets.controller.js';
import { ImageAssetsService } from './image-assets.service.js';
import { FetchNasaAssetSource, type ImageAssetFetchLimits, NasaAssetSource } from './nasa-asset-source.js';

@Module({
    controllers: [ImageAssetsController],
    providers: [
        {
            provide: IMAGE_ASSET_FETCH_LIMITS,
            useFactory: (config: AppConfig): ImageAssetFetchLimits => ({
                timeoutMs: config.imageAssetsTimeoutMs,
                maxBytes: config.imageAssetsMaxBytes,
            }),
            inject: [AppConfig],
        },
        {
            provide: IMAGE_ASSETS_LIMIT,
            useFactory: (config: AppConfig) => config.imageAssetsPerMinute,
            inject: [AppConfig],
        },
        {
            provide: IMAGE_ASSET_IN_FLIGHT_LIMITS,
            useFactory: (config: AppConfig): InFlightLimits => ({
                global: config.imageAssetsMaxInFlight,
                perIp: config.imageAssetsMaxInFlightPerIp,
            }),
            inject: [AppConfig],
        },
        { provide: NasaAssetSource, useClass: FetchNasaAssetSource },
        ImageAssetFetchSlots,
        ImageAssetLimiter,
        ImageAssetsService,
    ],
})
export class ImageAssetsModule {}
