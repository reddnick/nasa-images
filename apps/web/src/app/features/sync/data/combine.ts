import { toImageRecord, toPhraseRecord, toPolygonRecord } from './diff';
import { CombineSummary, LocalChange, TrackedSnapshot, TrimmedImage } from './sync.models';
import { ImageRecord, PhraseRecord, PolygonRecord } from './sync.schemas';

/** The source features' limits (history FR-004, editor FR-011), from their config tokens. */
export interface CombineLimits {
    readonly maxPhrases: number;
    readonly maxPolygonsPerImage: number;
}

/** The combined copy — the device's new copy and the account's, on the server's clock. */
export interface CombinedCopy {
    readonly phrases: readonly PhraseRecord[];
    readonly images: readonly ImageRecord[];
    readonly polygons: readonly PolygonRecord[];
}

export interface CombineResult {
    readonly snapshot: CombinedCopy;
    /** What the account needs to hold the same copy, on the device's clock: the server rebases every pushed time. */
    readonly changes: readonly LocalChange[];
    readonly summary: CombineSummary;
    /**
     * Device polygons whose id the account already uses on another image: never combined (one id,
     * one polygon — ADR-0009), so they stay out of both copies; the caller logs them.
     */
    readonly collidingPolygonIds: readonly string[];
}

type Origin = 'account' | 'device' | 'both';

interface Candidate<T> {
    readonly record: T;
    readonly origin: Origin;
}

/**
 * FR-005–FR-007 (plan «Combining»): the device's copy made without an account
 * combined with the account's, by the source features' rules, on a device's
 * first sign-in. `offsetMs = serverTime − deviceNow` from the full pull: the
 * device's times are rebased first, so both sides speak the server's clock
 * (FR-014) — and the changes are written back on the device's clock, because
 * the server rebases every pushed time (ADR-0009). Pure: the same inputs give
 * the same copy, so a retried combine never adds the counts twice.
 */
export function combine(
    local: TrackedSnapshot,
    account: TrackedSnapshot,
    offsetMs: number,
    limits: CombineLimits,
): CombineResult {
    const changes: LocalChange[] = [];
    const phrases = combinePhrases(local, account, offsetMs, limits, changes);
    const annotations = combineAnnotations(local, account, offsetMs, limits, changes);
    return {
        snapshot: { phrases: phrases.kept, images: annotations.images, polygons: annotations.polygons },
        changes,
        summary: {
            phrasesAdded: phrases.added,
            imagesAdded: annotations.imagesAdded,
            trimmed: annotations.trimmed,
        },
        collidingPolygonIds: annotations.collidingPolygonIds,
    };
}

/**
 * Equal phrases become one: counts added, earliest first use, latest last
 * use, the match count of the newer use (the rule `HistoryStorage.load()`
 * applies); then the most recently used `maxPhrases` stay.
 */
function combinePhrases(
    local: TrackedSnapshot,
    account: TrackedSnapshot,
    offsetMs: number,
    limits: CombineLimits,
    changes: LocalChange[],
): { readonly kept: PhraseRecord[]; readonly added: number } {
    const merged = new Map<string, Candidate<PhraseRecord>>();
    for (const entry of account.phrases) merged.set(entry.phrase, { record: toPhraseRecord(entry), origin: 'account' });
    for (const entry of local.phrases) {
        const mine = shiftPhrase(toPhraseRecord(entry), offsetMs);
        const known = merged.get(mine.phrase);
        if (!known) {
            merged.set(mine.phrase, { record: mine, origin: 'device' });
            continue;
        }
        const theirs = known.record;
        merged.set(mine.phrase, {
            origin: 'both',
            record: {
                phrase: mine.phrase,
                firstUsedAt: Math.min(mine.firstUsedAt, theirs.firstUsedAt),
                lastUsedAt: Math.max(mine.lastUsedAt, theirs.lastUsedAt),
                useCount: mine.useCount + theirs.useCount,
                openCount: mine.openCount + theirs.openCount,
                lastMatchCount: mine.lastUsedAt > theirs.lastUsedAt ? mine.lastMatchCount : theirs.lastMatchCount,
            },
        });
    }

    const candidates = [...merged.values()];
    const dropped = new Set(leastRecent(candidates, c => c.record.lastUsedAt, limits.maxPhrases));
    const kept: PhraseRecord[] = [];
    let added = 0;
    for (const candidate of candidates) {
        if (dropped.has(candidate)) {
            if (candidate.origin !== 'device') changes.push({ op: 'phrase.remove', phrase: candidate.record.phrase });
            continue;
        }
        kept.push(candidate.record);
        if (candidate.origin === 'device') added += 1;
        if (candidate.origin !== 'account') {
            changes.push({ op: 'phrase.put', phrase: shiftPhrase(candidate.record, -offsetMs) });
        }
    }
    return { kept, added };
}

interface CombinedAnnotations {
    readonly images: ImageRecord[];
    readonly polygons: PolygonRecord[];
    readonly imagesAdded: number;
    readonly trimmed: TrimmedImage[];
    readonly collidingPolygonIds: string[];
}

/**
 * Polygons: union by id (one id on both sides → the copy changed later);
 * per image the `maxPolygonsPerImage` most recently changed stay. Account
 * polygons keep their place in the stack; the device's are added above
 * them in their own order, coloured by their new place. The account's frame
 * wins and the device's polygons are rescaled to it (editor FR-024).
 */
function combineAnnotations(
    local: TrackedSnapshot,
    account: TrackedSnapshot,
    offsetMs: number,
    limits: CombineLimits,
    changes: LocalChange[],
): CombinedAnnotations {
    const accountImages = new Map(account.images.map(image => [image.id, toImageRecord(image)]));
    const localImages = new Map(local.images.map(image => [image.id, toImageRecord(image)]));
    const images = new Map<string, ImageRecord>(accountImages);
    for (const [id, mine] of localImages) {
        const theirs = accountImages.get(id);
        const title = theirs?.title ?? mine.title;
        images.set(id, theirs ? { ...theirs, ...(title === undefined ? {} : { title }) } : mine);
    }

    // Account polygons first, by image, so the stack and the summary follow the account's order.
    const byImage = new Map<string, Candidate<PolygonRecord>[]>();
    const collidingPolygonIds: string[] = [];
    const accountPolygons = new Map(account.polygons.map(polygon => [polygon.id, toPolygonRecord(polygon)]));
    for (const polygon of accountPolygons.values())
        group(byImage, polygon.imageId).push({ record: polygon, origin: 'account' });
    for (const entry of local.polygons) {
        const mine = toCombinedFrame(shiftPolygon(toPolygonRecord(entry), offsetMs), localImages, images);
        const theirs = accountPolygons.get(mine.id);
        const siblings = group(byImage, mine.imageId);
        if (!theirs) {
            siblings.push({ record: mine, origin: 'device' });
            continue;
        }
        if (theirs.imageId !== mine.imageId) {
            collidingPolygonIds.push(mine.id);
            continue;
        }
        if (mine.changedAt <= theirs.changedAt) continue;
        const index = siblings.findIndex(candidate => candidate.record.id === mine.id);
        siblings[index] = { origin: 'both', record: { ...mine, order: theirs.order, colorIndex: theirs.colorIndex } };
    }

    const polygons: PolygonRecord[] = [];
    const trimmed: TrimmedImage[] = [];
    let imagesAdded = 0;
    for (const [imageId, candidates] of byImage) {
        const dropped = new Set(leastRecent(candidates, c => c.record.changedAt, limits.maxPolygonsPerImage));
        const kept = candidates.filter(candidate => !dropped.has(candidate));
        const fromAccount = kept.filter(candidate => candidate.origin !== 'device');
        const fromDevice = kept
            .filter(candidate => candidate.origin === 'device')
            .sort(
                (a, b) =>
                    a.record.order - b.record.order ||
                    a.record.createdAt - b.record.createdAt ||
                    compare(a.record.id, b.record.id),
            );
        const top = fromAccount.reduce((max, candidate) => Math.max(max, candidate.record.order), -1);
        const stacked = fromDevice.map((candidate, index): Candidate<PolygonRecord> => {
            const order = top + 1 + index;
            // Owner 2026-12-04: a device polygon keeps its colour; two of one colour side by side are acceptable.
            return { ...candidate, record: { ...candidate.record, order } };
        });

        const image = images.get(imageId);
        for (const candidate of [...fromAccount, ...stacked]) {
            polygons.push(candidate.record);
            if (candidate.origin !== 'account' && image) {
                changes.push({ op: 'polygon.put', polygon: shiftPolygon(candidate.record, -offsetMs), image });
            }
        }
        for (const candidate of dropped) {
            if (candidate.origin !== 'device')
                changes.push({ op: 'polygon.remove', polygonId: candidate.record.id, imageId });
        }

        if (dropped.size > 0) {
            trimmed.push({
                imageId,
                title: accountImages.get(imageId)?.title ?? localImages.get(imageId)?.title ?? imageId,
            });
        }
        const hadNone = !candidates.some(candidate => candidate.origin !== 'device');
        if (hadNone && stacked.length > 0) imagesAdded += 1;
        // The account learns a title it lacked even when no polygon of the image is sent.
        const isCarried = stacked.length > 0 || fromAccount.some(candidate => candidate.origin === 'both');
        const theirs = accountImages.get(imageId);
        if (image && theirs && kept.length > 0 && !isCarried && image.title !== theirs.title) {
            changes.push({ op: 'image.put', image });
        }
    }

    return { images: [...images.values()], polygons, imagesAdded, trimmed, collidingPolygonIds };
}

/** The candidates beyond `keep`, least recent first to go; ties keep the earlier in the list (stable). */
function leastRecent<T>(candidates: readonly T[], time: (candidate: T) => number, keep: number): T[] {
    if (candidates.length <= keep) return [];
    return [...candidates].sort((a, b) => time(a) - time(b)).slice(0, candidates.length - keep);
}

function group<T>(groups: Map<string, T[]>, key: string): T[] {
    let list = groups.get(key);
    if (!list) {
        list = [];
        groups.set(key, list);
    }
    return list;
}

function compare(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}

function shiftPhrase(record: PhraseRecord, by: number): PhraseRecord {
    return { ...record, firstUsedAt: record.firstUsedAt + by, lastUsedAt: record.lastUsedAt + by };
}

function shiftPolygon(record: PolygonRecord, by: number): PolygonRecord {
    return { ...record, createdAt: record.createdAt + by, changedAt: record.changedAt + by };
}

/** A device polygon drawn over a frame the account measured differently is rescaled to the account's. */
function toCombinedFrame(
    polygon: PolygonRecord,
    localImages: ReadonlyMap<string, ImageRecord>,
    images: ReadonlyMap<string, ImageRecord>,
): PolygonRecord {
    const drawnOn = localImages.get(polygon.imageId);
    const frame = images.get(polygon.imageId);
    if (!drawnOn || !frame) return polygon;
    if (drawnOn.frameWidth === frame.frameWidth && drawnOn.frameHeight === frame.frameHeight) return polygon;
    const sx = frame.frameWidth / drawnOn.frameWidth;
    const sy = frame.frameHeight / drawnOn.frameHeight;
    return { ...polygon, vertices: polygon.vertices.map(vertex => ({ x: vertex.x * sx, y: vertex.y * sy })) };
}

/**
 * When a combined change was made, on the device's clock (sync decision, HANDOFF → Deviations T423): the
 * item's own last change — a phrase's last use, a polygon's last change, and for an account item the caps
 * drop, that item's — not the moment of signing in. The changes are queued with the full pull's cursor as
 * their `baseCursor`, so the server floors each one past every version and removal the pull held (ADR-0009):
 * nothing the account removed before the sign-in beats the device's data (FR-005). A removal another device
 * makes while the combine is under way is later than the device's older data and still wins (FR-012), as it
 * would against any other change made before it. A title has no time of its own; nothing is after `now`.
 */
export function combinedMadeAt(change: LocalChange, account: TrackedSnapshot, offsetMs: number, now: number): number {
    const time = ((): number | undefined => {
        switch (change.op) {
            case 'phrase.put':
                return change.phrase.lastUsedAt;
            case 'polygon.put':
                return change.polygon.changedAt;
            case 'phrase.remove': {
                const dropped = account.phrases.find(entry => entry.phrase === change.phrase);
                return dropped === undefined ? undefined : dropped.lastUsedAt - offsetMs;
            }
            case 'polygon.remove': {
                const dropped = account.polygons.find(polygon => polygon.id === change.polygonId);
                return dropped === undefined ? undefined : (dropped.changedAt ?? dropped.createdAt) - offsetMs;
            }
            default:
                return undefined;
        }
    })();
    return time === undefined ? now : Math.max(0, Math.min(now, Math.round(time)));
}
