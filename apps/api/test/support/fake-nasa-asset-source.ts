import { type AssetFetchResult, NasaAssetSource } from '../../src/modules/image-assets/index.js';

/** The NASA asset host, faked: answers what the test set and remembers each URL it was asked for. */
export class FakeNasaAssetSource extends NasaAssetSource {
    readonly urls: URL[] = [];
    private result: AssetFetchResult = { kind: 'status', status: 404 };

    answer(result: AssetFetchResult): void {
        this.result = result;
    }

    fetch(url: URL): Promise<AssetFetchResult> {
        this.urls.push(url);
        return Promise.resolve(this.result);
    }
}

/** Wired when a suite gives no fake: an image request then fails loudly instead of reaching NASA. */
export class UnreachableNasaAssetSource extends NasaAssetSource {
    fetch(url: URL): Promise<AssetFetchResult> {
        return Promise.reject(new Error(`this suite has no fake NASA asset source, and asked for ${url.pathname}`));
    }
}
