import { Inject, Injectable } from '@nestjs/common';

import { IMAGE_ASSET_FETCH_LIMITS } from './image-assets.constants.js';

/** The bounds of one upstream fetch — `IMAGE_ASSETS_TIMEOUT_MS` and `IMAGE_ASSETS_MAX_BYTES` (env). */
export interface ImageAssetFetchLimits {
    readonly timeoutMs: number;
    readonly maxBytes: number;
}

/** What one upstream fetch came to; the service maps each kind to an answer. */
export type AssetFetchResult =
    | { readonly kind: 'ok'; readonly contentType: string | null; readonly bytes: Uint8Array }
    /** Any answer but `200`; the body was not read. */
    | { readonly kind: 'status'; readonly status: number }
    | { readonly kind: 'too-large' }
    | { readonly kind: 'timeout' }
    /** The client went away first; the fetch was dropped. */
    | { readonly kind: 'aborted' }
    /** A redirect, a network failure (`request`) or a body that broke off (`body`). */
    | { readonly kind: 'failed'; readonly stage: 'request' | 'body' };

/**
 * The boundary to the NASA asset host (platform/pwa plan «API contract»):
 * the only place that makes the upstream request. Unit and e2e tests
 * replace it with a fake, so they never reach NASA.
 */
export abstract class NasaAssetSource {
    /**
     * Fetches an already checked URL; never throws for an upstream failure.
     * `clientGone` aborts the fetch when the client disconnects.
     */
    abstract fetch(url: URL, clientGone?: AbortSignal): Promise<AssetFetchResult>;
}

/**
 * The real source: a plain `GET` with `Accept: image/*` and nothing of the
 * client's — no cookies, no headers — that refuses redirects, gives up
 * after `timeoutMs` (headers and body together) or as soon as the client
 * goes away, and never holds more than `maxBytes` of a body.
 */
@Injectable()
export class FetchNasaAssetSource extends NasaAssetSource {
    constructor(@Inject(IMAGE_ASSET_FETCH_LIMITS) private readonly limits: ImageAssetFetchLimits) {
        super();
    }

    async fetch(url: URL, clientGone?: AbortSignal): Promise<AssetFetchResult> {
        const timeout = AbortSignal.timeout(this.limits.timeoutMs);
        const signal = clientGone === undefined ? timeout : AbortSignal.any([timeout, clientGone]);
        /** Why a fetch that threw stopped: the client, the clock, or the upstream itself. */
        const stopped = (stage: 'request' | 'body'): AssetFetchResult => {
            if (clientGone?.aborted === true) return { kind: 'aborted' };
            return timeout.aborted ? { kind: 'timeout' } : { kind: 'failed', stage };
        };
        let response: Response;
        try {
            response = await fetch(url, {
                method: 'GET',
                headers: { Accept: 'image/*' },
                redirect: 'error',
                credentials: 'omit',
                signal,
            });
        } catch {
            return stopped('request');
        }
        if (response.status !== 200) {
            await discard(response);
            return { kind: 'status', status: response.status };
        }
        const declaredLength = Number(response.headers.get('content-length') ?? Number.NaN);
        if (declaredLength > this.limits.maxBytes) {
            await discard(response);
            return { kind: 'too-large' };
        }
        try {
            const bytes = await readAtMost(response, this.limits.maxBytes);
            if (bytes === undefined) return { kind: 'too-large' };
            return { kind: 'ok', contentType: response.headers.get('content-type'), bytes };
        } catch {
            return stopped('body');
        }
    }
}

/** Reads the body chunk by chunk; stops and returns `undefined` the moment it passes `maxBytes`. */
async function readAtMost(response: Response, maxBytes: number): Promise<Uint8Array | undefined> {
    const reader = response.body?.getReader();
    if (reader === undefined) return new Uint8Array(0);
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return undefined;
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return bytes;
}

/** Drops a body that will not be read, so the connection is released; a failure to do so changes nothing. */
async function discard(response: Response): Promise<void> {
    await response.body?.cancel().catch(() => undefined);
}
