import type { PullResult, SyncQuota, SyncRecord } from '@nasa-search/contracts';

/** `data` of a pull answer — exactly `pullResultSchema` of the contracts, which Swagger documents. */
export class PullView {
    readonly records: readonly SyncRecord[];
    readonly cursor: number;
    readonly hasMore: boolean;
    readonly quota: SyncQuota;
    readonly serverTime: number;
    readonly dataVersion: number;

    private constructor(page: PullResult) {
        this.records = page.records;
        this.cursor = page.cursor;
        this.hasMore = page.hasMore;
        this.quota = page.quota;
        this.serverTime = page.serverTime;
        this.dataVersion = page.dataVersion;
    }

    static from(page: PullResult): PullView {
        return new PullView(page);
    }
}
