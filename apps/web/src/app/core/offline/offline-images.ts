import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, timeout } from 'rxjs';

import { OFFLINE_CONFIG } from '../config/offline-config.token';
import { AppLogger } from '../logging/app-logger';
import { describeError } from '../logging/describe-error';

import { OfflineStore } from './offline-store';

/** The only origin whose assets are saved, and the only path shape: `/image/<nasa id>/<file>`. */
const ASSET_ORIGIN = 'https://images-assets.nasa.gov';
/** Below the proxy's 4 fetches in flight per IP (ADR-0012), so thumbnails shown together are not refused. */
const MAX_DOWNLOADS_AT_ONCE = 2;

/**
 * Saves NASA images for offline use and shows saved ones (FR-006, FR-011, FR-012; ADR-0012).
 *
 * `save` maps an asset URL to the API's same-origin proxy, downloads it — at most two at once,
 * the rest queued, each given up after `downloadTimeoutMs` so a stalled one never holds its
 * slot — and puts the blob in the Offline Store. Any other URL, an error answer or a
 * body that is not an image means "not saved" (FR-027); each kind of failure is logged once.
 *
 * `source` gives a saved image's object URL, made once for the session and revoked as soon as
 * its entry leaves the store — evicted, pruned or cleared on sign-out (FR-025).
 */
@Injectable({ providedIn: 'root' })
export class OfflineImages {
    private readonly http = inject(HttpClient);
    private readonly store = inject(OfflineStore);
    private readonly config = inject(OFFLINE_CONFIG);
    private readonly logger = inject(AppLogger);
    private readonly view = inject(DOCUMENT).defaultView;
    private readonly sources = new Map<string, Promise<string | null>>();
    private readonly queue: (() => void)[] = [];
    private downloads = 0;
    private readonly warned = new Set<string>();

    constructor() {
        this.store.removed.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(keys => this.revoke(keys));
    }

    /**
     * Downloads `assetUrl` through the proxy and saves it under `key`; `hasPolygons` marks a
     * viewer image whose Annotated Image has polygons (FR-028). `false` when it was not saved —
     * not a NASA asset, a failed download, or the store's `too-large` / `unavailable`, each
     * already logged where it happened.
     */
    async save(kind: 'thumbnail' | 'image', key: string, assetUrl: string, hasPolygons = false): Promise<boolean> {
        const path = this.proxyPath(assetUrl);
        if (!path) return false;

        await this.takeSlot();
        let body: Blob | null;
        try {
            body = await this.download(path);
        } finally {
            this.releaseSlot();
        }
        if (!body) return false;

        const savedAt = Date.now();
        const result =
            kind === 'thumbnail'
                ? await this.store.put({ kind, key, savedAt, url: assetUrl }, body)
                : await this.store.put({ kind, key, savedAt, url: assetUrl, hasPolygons }, body);
        return result === 'saved';
    }

    /** The saved image under `key` as an object URL for this session, or `null` when none is saved. */
    source(key: string): Promise<string | null> {
        let source = this.sources.get(key);
        if (!source) {
            source = this.objectUrl(key);
            this.sources.set(key, source);
        }
        return source;
    }

    private async objectUrl(key: string): Promise<string | null> {
        const record = await this.store.read(key);
        const url = record?.payload instanceof Blob && this.view ? this.view.URL.createObjectURL(record.payload) : null;
        if (url === null) this.sources.delete(key);
        return url;
    }

    private revoke(keys: readonly string[]): void {
        for (const key of keys) {
            const source = this.sources.get(key);
            if (!source) continue;
            this.sources.delete(key);
            void source.then(url => {
                if (url !== null) this.view?.URL.revokeObjectURL(url);
            });
        }
    }

    /** `https://images-assets.nasa.gov/image/<id>/<file>` → `<imageProxyBase>/<id>/<file>`; anything else: `null`. */
    private proxyPath(assetUrl: string): string | null {
        let url: URL;
        try {
            url = new URL(assetUrl);
        } catch {
            return null;
        }
        if (url.origin !== ASSET_ORIGIN || url.search !== '' || url.hash !== '') return null;
        const [root, kind, nasaId, fileName, ...rest] = url.pathname.split('/');
        if (root !== '' || kind !== 'image' || !nasaId || !fileName || rest.length > 0) return null;
        return `${this.config.imageProxyBase}/${nasaId}/${fileName}`;
    }

    private async download(path: string): Promise<Blob | null> {
        try {
            const body = await firstValueFrom(
                this.http.get(path, { responseType: 'blob' }).pipe(timeout({ first: this.config.downloadTimeoutMs })),
            );
            if (body.type.startsWith('image/')) return body;
            this.warnOnce('Saved content: the image proxy answered with something other than an image', {
                type: body.type,
            });
        } catch (error: unknown) {
            this.warnOnce('Saved content: an image could not be downloaded for saving', {
                error: describeError(error),
            });
        }
        return null;
    }

    private takeSlot(): Promise<void> {
        if (this.downloads < MAX_DOWNLOADS_AT_ONCE) {
            this.downloads += 1;
            return Promise.resolve();
        }
        return new Promise(resolve => this.queue.push(resolve));
    }

    /** Hands the slot straight to the next queued download, or frees it. */
    private releaseSlot(): void {
        const next = this.queue.shift();
        if (next) next();
        else this.downloads -= 1;
    }

    /** One line per kind of failure per session: the first of each explains every later "not saved" (FR-027). */
    private warnOnce(message: string, context: Readonly<Record<string, unknown>>): void {
        if (this.warned.has(message)) return;
        this.warned.add(message);
        this.logger.warn(message, context);
    }
}
