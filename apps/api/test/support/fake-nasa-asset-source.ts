import { type AssetFetchResult, NasaAssetSource } from '../../src/modules/image-assets/index.js';

interface HeldFetch {
    readonly finish: (result: AssetFetchResult) => void;
    readonly clientGone: AbortSignal | undefined;
}

/**
 * The NASA asset host, faked: answers what the test set and remembers each
 * URL it was asked for. After `hold()`, fetches wait until `finishOne()`, or
 * end as `aborted` when their client goes away — as the real source does.
 */
export class FakeNasaAssetSource extends NasaAssetSource {
    readonly urls: URL[] = [];
    readonly held: HeldFetch[] = [];
    private result: AssetFetchResult = { kind: 'status', status: 404 };
    private isHolding = false;

    answer(result: AssetFetchResult): void {
        this.result = result;
        this.isHolding = false;
    }

    hold(): void {
        this.isHolding = true;
    }

    /** Ends the oldest held fetch with the current answer. */
    finishOne(): void {
        this.held.shift()?.finish(this.result);
    }

    fetch(url: URL, clientGone?: AbortSignal): Promise<AssetFetchResult> {
        this.urls.push(url);
        if (!this.isHolding) return Promise.resolve(this.result);
        return new Promise(resolve => {
            const entry: HeldFetch = {
                finish: result => {
                    const index = this.held.indexOf(entry);
                    if (index >= 0) this.held.splice(index, 1);
                    resolve(result);
                },
                clientGone,
            };
            clientGone?.addEventListener('abort', () => entry.finish({ kind: 'aborted' }), { once: true });
            this.held.push(entry);
        });
    }
}

/** Wired when a suite gives no fake: an image request then fails loudly instead of reaching NASA. */
export class UnreachableNasaAssetSource extends NasaAssetSource {
    fetch(url: URL): Promise<AssetFetchResult> {
        return Promise.reject(new Error(`this suite has no fake NASA asset source, and asked for ${url.pathname}`));
    }
}
