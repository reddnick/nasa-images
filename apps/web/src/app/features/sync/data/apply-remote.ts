import { itemKeyOfRecord } from './item-keys';
import { ImageRecord, PhraseRecord, PolygonRecord, SyncRecord } from './sync.schemas';

/**
 * What the account's records mean for the two stores — the payloads of
 * `historyActions.remoteApplied` and `annotationsActions.remoteApplied`
 * (plan «Actions»). The reducers apply them as given: no prefix rule, no
 * cap — the account already applied those.
 */
export interface RemoteApplication {
    readonly history: {
        readonly upserts: readonly PhraseRecord[];
        readonly removals: readonly string[];
    };
    readonly annotations: {
        readonly images: readonly ImageRecord[];
        readonly polygons: readonly PolygonRecord[];
        readonly removedPolygonIds: readonly string[];
    };
}

/**
 * FR-009, FR-010, FR-011 (plan «Applying remote records»): the latest
 * version of every item in `records` — by the account's order (`seq`), since
 * pulled pages and push answers may arrive in any order — split by store.
 * An item with a change of this device still waiting (`pendingKeys`, item
 * keys) is skipped: the push answers it with the winning record. The clears
 * have keys of their own and hold nothing back.
 */
export function applyRemote(records: readonly SyncRecord[], pendingKeys: ReadonlySet<string>): RemoteApplication {
    const latest = new Map<string, SyncRecord>();
    for (const record of records) {
        const key = itemKeyOfRecord(record);
        const known = latest.get(key);
        if (!pendingKeys.has(key) && (known === undefined || record.seq > known.seq)) latest.set(key, record);
    }

    const upserts: PhraseRecord[] = [];
    const removals: string[] = [];
    const images: ImageRecord[] = [];
    const polygons: PolygonRecord[] = [];
    const removedPolygonIds: string[] = [];
    for (const record of latest.values()) {
        if (record.kind === 'image') images.push(record.image);
        else if (record.kind === 'phrase') {
            if (record.removed) removals.push(record.key);
            else upserts.push(record.phrase);
        } else if (record.removed) removedPolygonIds.push(record.key);
        else polygons.push(record.polygon);
    }
    return { history: { upserts, removals }, annotations: { images, polygons, removedPolygonIds } };
}
