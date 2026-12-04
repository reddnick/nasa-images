import type { ChangeResult, PushResult, SyncQuota } from '@nasa-search/contracts';

/**
 * `data` of a push answer — exactly `pushResultSchema` of the contracts,
 * which Swagger documents. Built field by field from the service's result,
 * whose records the repository builds field by field from the rows: no
 * column of a table (account id, change id, counters) reaches the client.
 */
export class PushResultView {
    readonly results: readonly ChangeResult[];
    readonly trimmed: PushResult['trimmed'];
    readonly quota: SyncQuota;
    readonly serverTime: number;
    readonly dataVersion: number;

    private constructor(result: PushResult) {
        this.results = result.results;
        this.trimmed = result.trimmed;
        this.quota = result.quota;
        this.serverTime = result.serverTime;
        this.dataVersion = result.dataVersion;
    }

    static from(result: PushResult): PushResultView {
        return new PushResultView(result);
    }
}
