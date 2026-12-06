import { performance } from 'node:perf_hooks';

import { Injectable, Logger } from '@nestjs/common';

import { AppException } from '../../common/errors/app.exception.js';

import { ImageAssetFetchSlots } from './image-asset-fetch-slots.js';
import { ImageAssetLimiter } from './image-asset-limiter.js';
import { IMAGE_TYPE_BY_EXTENSION, type ImageAssetType, NASA_ASSET_ORIGINS } from './image-assets.constants.js';
import { ImageAssetsErrors } from './image-assets.errors.js';
import type { ImageAssetParamsInput } from './image-assets.schemas.js';
import { type AssetFetchResult, NasaAssetSource } from './nasa-asset-source.js';

/** One NASA image, whole, ready to answer. */
export interface ImageAsset {
    readonly contentType: ImageAssetType;
    readonly bytes: Uint8Array;
}

/**
 * The image proxy's rules (platform/pwa plan «API contract», ADR-0012): at
 * most `IMAGE_ASSETS_MAX_IN_FLIGHT` fetches run at once (`…_PER_IP` per
 * source), a source IP saves at most `IMAGE_ASSETS_PER_MINUTE` images a minute, the
 * URL is built from the allow-listed origin and checked again before any
 * fetch, only the three image types of the file's extension family pass,
 * and every upstream outcome maps to one stable error code.
 */
@Injectable()
export class ImageAssetsService {
    private readonly logger = new Logger(ImageAssetsService.name);

    constructor(
        private readonly source: NasaAssetSource,
        private readonly limiter: ImageAssetLimiter,
        private readonly slots: ImageAssetFetchSlots,
    ) {}

    /** The asset `params` name, fetched for the client at `sourceIp`; `clientGone` drops it if the client leaves. */
    async fetch(params: ImageAssetParamsInput, sourceIp: string, clientGone?: AbortSignal): Promise<ImageAsset> {
        // In-flight first: a refusal here spends none of the minute's quota.
        const slot = this.slots.acquire(sourceIp);
        if (!slot.allowed) throw ImageAssetsErrors.tooManyInFlight();
        try {
            const gate = this.limiter.take(sourceIp);
            if (!gate.allowed) throw ImageAssetsErrors.tooManyRequests(gate.retryAfterMs);
            return await this.fetchChecked(params, clientGone);
        } finally {
            slot.release();
        }
    }

    private async fetchChecked(
        params: ImageAssetParamsInput,
        clientGone: AbortSignal | undefined,
    ): Promise<ImageAsset> {
        const url = assetUrl(params);
        if (url === undefined) {
            // Only names the schema refuses fold away; the source is never asked.
            this.logger.warn(`Image asset ${JSON.stringify(params.nasaId)} refused: the built URL failed its check`);
            throw ImageAssetsErrors.notFound();
        }
        const started = performance.now();
        const result = await this.source.fetch(url, clientGone);
        const asset = toAsset(result, params.fileName);
        if (asset instanceof AppException) {
            const elapsed = Math.round(performance.now() - started);
            this.logger.warn(
                `Image asset ${JSON.stringify(params.nasaId)} failed: ${describe(result)} after ${elapsed} ms`,
            );
            throw asset;
        }
        return asset;
    }
}

/**
 * `https://images-assets.nasa.gov/image/<nasaId>/<fileName>`, each name one
 * encoded segment — or `undefined` when the parsed URL is not exactly that
 * (a `.` or `..` segment folded away, any other trick).
 */
function assetUrl({ nasaId, fileName }: ImageAssetParamsInput): URL | undefined {
    const [origin] = NASA_ASSET_ORIGINS;
    const path = `/image/${encodeURIComponent(nasaId)}/${encodeURIComponent(fileName)}`;
    const url = new URL(path, origin);
    const isAllowedOrigin = NASA_ASSET_ORIGINS.some(allowed => allowed === url.origin);
    const isExactPath = url.pathname === path && url.search === '' && url.hash === '';
    return isAllowedOrigin && isExactPath ? url : undefined;
}

/** The image, or the error that answers the upstream outcome. */
function toAsset(result: AssetFetchResult, fileName: string): ImageAsset | AppException {
    switch (result.kind) {
        case 'ok': {
            const contentType = expectedType(fileName);
            const isExpected = contentType !== undefined && mediaType(result.contentType) === contentType;
            if (!isExpected || result.bytes.byteLength === 0) return ImageAssetsErrors.upstreamFailed();
            return { contentType, bytes: result.bytes };
        }
        case 'status':
            // S3 answers 403 for a key that does not exist.
            return result.status === 403 || result.status === 404
                ? ImageAssetsErrors.notFound()
                : ImageAssetsErrors.upstreamFailed();
        case 'too-large':
            return ImageAssetsErrors.tooLarge();
        case 'timeout':
            return ImageAssetsErrors.upstreamTimeout();
        case 'failed':
        case 'aborted':
            // After `aborted` the client is gone, so nobody reads this answer.
            return ImageAssetsErrors.upstreamFailed();
    }
}

/** The type the file name's extension allows, from the three. */
function expectedType(fileName: string): ImageAssetType | undefined {
    const extension = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
    return Object.entries(IMAGE_TYPE_BY_EXTENSION).find(([known]) => known === extension)?.[1];
}

/** `IMAGE/JPEG; charset=x` → `image/jpeg`. */
function mediaType(contentType: string | null): string | undefined {
    return contentType?.split(';')[0]?.trim().toLowerCase();
}

/** What went wrong, for the log: the upstream status or the kind of failure — never headers or bodies. */
function describe(result: AssetFetchResult): string {
    switch (result.kind) {
        case 'ok':
            return 'upstream 200 with a type or body that is not allowed';
        case 'status':
            return `upstream ${result.status}`;
        case 'too-large':
            return 'upstream over the size limit';
        case 'timeout':
            return 'upstream timeout';
        case 'failed':
            return `upstream ${result.stage} failure`;
        case 'aborted':
            return 'client went away';
    }
}
