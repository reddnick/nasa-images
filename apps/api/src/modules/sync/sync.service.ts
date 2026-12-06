import type {
    ChangeResult,
    PullQuery,
    PullResult,
    PushChanges,
    PushResult,
    SyncQuota,
    WireChange,
} from '@nasa-search/contracts';
import { timesAhead } from '@nasa-search/contracts';
import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { Clock } from '../../common/clock/clock.js';

import { type Current, decideClear, decidePut, decideRemove, type Decision, isClearedBy } from './conflict.js';
import { effectiveTimeOf, type Placed, type PushClock, pushClockOf, rebase } from './effective-time.js';
import { SyncPushLimiter } from './sync-push-limiter.js';
import {
    MAX_ANNOTATED_IMAGES,
    MAX_PHRASES,
    MAX_POLYGONS_PER_IMAGE,
    RECEIPT_SWEEP_INTERVAL_MS,
    RECEIPT_TTL_MS,
    SYNC_DATA_VERSIONS,
    type SyncDataVersions,
} from './sync.constants.js';
import { SyncErrors } from './sync.errors.js';
import type { ItemRef, Marker, NewVersion, StoredVersion } from './sync.models.js';
import { type AccountSyncStore, SyncRepository } from './sync.repository.js';

type ChangeOf<Op extends WireChange['op']> = Extract<WireChange, { op: Op }>;

/** How one change was answered, before the records are read. */
type Answer =
    | { readonly id: string; readonly outcome: 'applied' | 'superseded'; readonly item: ItemRef | null }
    | { readonly id: string; readonly outcome: 'over-quota' };

interface Trimmed {
    readonly imageId: string;
    readonly title?: string;
}

function placedOf(version: StoredVersion | null): Placed | null {
    return version === null ? null : { at: version.effectiveAt, seq: version.seq };
}

function currentOf(version: StoredVersion | null): Current | null {
    return version === null ? null : { effectiveAt: version.effectiveAt, removed: version.removed };
}

function outcomeOf(decision: Decision): 'applied' | 'superseded' {
    return decision.outcome === 'apply' ? 'applied' : 'superseded';
}

/**
 * One push, inside its transaction (plan § push): each change in array
 * order — receipt, effective time, decision, write — then the caps, then
 * the records the answers carry. Each step awaits the one before it: the
 * changes of one push are applied strictly in order (ADR-0014).
 */
class PushBatch {
    private readonly touchedImages = new Set<string>();
    private hasNewPhrases = false;
    /** No author can have pulled a version this push writes: cursors are capped at the account's last seq before it. */
    private readonly seqAtStart: number;

    private constructor(
        private readonly store: AccountSyncStore,
        private readonly clock: PushClock,
        seqAtStart: number,
    ) {
        this.seqAtStart = seqAtStart;
    }

    /** The account's last seq before this push. */
    get seqBefore(): number {
        return this.seqAtStart;
    }

    /** A batch on `store`, which knows the account's last seq before the push. */
    static async start(store: AccountSyncStore, clock: PushClock): Promise<PushBatch> {
        return new PushBatch(store, clock, await store.lastSeq());
    }

    async run(
        changes: readonly WireChange[],
    ): Promise<{ results: ChangeResult[]; trimmed: Trimmed[]; quota: SyncQuota }> {
        // One change at a time, in array order: each reads what the one before it wrote.
        const answers: Answer[] = [];
        for (const [index, change] of changes.entries()) answers.push(await this.answer(change, index));
        const cause = changes.at(-1)?.id ?? '';
        if (this.hasNewPhrases) await this.capPhrases(cause);
        const trimmed: Trimmed[] = [];
        for (const imageId of this.touchedImages) trimmed.push(...(await this.capPolygons(imageId, cause)));
        const results: ChangeResult[] = [];
        for (const answer of answers) results.push(await this.resultOf(answer));
        return { results, trimmed, quota: await this.quota() };
    }

    async quota(): Promise<SyncQuota> {
        return { annotatedImages: await this.store.annotatedImageCount(), limit: MAX_ANNOTATED_IMAGES };
    }

    /** FR-015, FR-019: a known change id is answered from its receipt and not applied again. */
    private async answer(change: WireChange, index: number): Promise<Answer> {
        const receipt = await this.store.receipt(change.id);
        if (receipt !== null) return { id: change.id, outcome: receipt.outcome, item: receipt.item };
        const answer = await this.apply(change, index);
        if (answer.outcome !== 'over-quota') {
            await this.store.writeReceipt({
                changeId: change.id,
                outcome: answer.outcome,
                item: answer.item,
                appliedAt: this.clock.receivedAt,
            });
        }
        return answer;
    }

    private async apply(change: WireChange, index: number): Promise<Answer> {
        switch (change.op) {
            case 'phrase.put':
                return this.putPhrase(change);
            case 'phrase.remove':
                return this.removePhrase(change);
            case 'history.clear':
                return this.clearHistory(change);
            case 'image.put':
                return this.putImage(change);
            case 'polygon.put':
                return this.putPolygon(change, index);
            case 'polygon.remove':
                return this.removePolygon(change);
            case 'image.clear':
                return this.clearImage(change);
        }
    }

    private async version(effectiveAt: number, changeId: string): Promise<NewVersion> {
        return { seq: await this.store.nextSeq(), effectiveAt, changeId };
    }

    private effectiveAt(change: WireChange, held: readonly (Placed | null)[]): number {
        return effectiveTimeOf(this.clock, change.madeAt, Math.min(change.baseCursor, this.seqAtStart), held);
    }

    // --- phrases -------------------------------------------------------------

    private async putPhrase(change: ChangeOf<'phrase.put'>): Promise<Answer> {
        const key = change.phrase.phrase;
        const item: ItemRef = { kind: 'phrase', key };
        const current = await this.store.phrase(key);
        const marker = await this.store.historyCleared();
        const effectiveAt = this.effectiveAt(change, [placedOf(current), marker]);
        const decision = decidePut(currentOf(current), marker?.at ?? null, effectiveAt);
        if (decision.outcome === 'superseded') {
            // The clear removed it before this put was made: its device gets the tombstone (FR-012).
            if (decision.by === 'marker' && marker !== null && current?.removed !== true) {
                await this.store.removePhrase(key, await this.version(marker.at, change.id));
            }
            return { id: change.id, outcome: 'superseded', item };
        }
        const record = {
            ...change.phrase,
            firstUsedAt: rebase(this.clock, change.phrase.firstUsedAt),
            lastUsedAt: rebase(this.clock, change.phrase.lastUsedAt),
        };
        await this.store.putPhrase(record, await this.version(effectiveAt, change.id));
        this.hasNewPhrases = true;
        return { id: change.id, outcome: 'applied', item };
    }

    private async removePhrase(change: ChangeOf<'phrase.remove'>): Promise<Answer> {
        const item: ItemRef = { kind: 'phrase', key: change.phrase };
        const current = await this.store.phrase(change.phrase);
        const effectiveAt = this.effectiveAt(change, [placedOf(current), await this.store.historyCleared()]);
        const decision = decideRemove(currentOf(current), effectiveAt);
        if (decision.outcome === 'apply')
            await this.store.removePhrase(change.phrase, await this.version(effectiveAt, change.id));
        return { id: change.id, outcome: outcomeOf(decision), item };
    }

    /** FR-012: moves the marker and tombstones every live phrase made before it. */
    private async clearHistory(change: ChangeOf<'history.clear'>): Promise<Answer> {
        const marker = await this.store.historyCleared();
        const live = await this.store.livePhrases();
        const effectiveAt = this.effectiveAt(change, [marker, ...live.map(placedOf)]);
        const decision = decideClear(marker?.at ?? null, effectiveAt);
        if (decision.outcome === 'apply') {
            for (const phrase of live) {
                if (isClearedBy(phrase.effectiveAt, effectiveAt)) {
                    await this.store.removePhrase(phrase.key, await this.version(effectiveAt, change.id));
                }
            }
            await this.store.setHistoryCleared({ at: effectiveAt, seq: await this.store.nextSeq() });
        }
        return { id: change.id, outcome: outcomeOf(decision), item: null };
    }

    // --- images and polygons -------------------------------------------------

    private async putImage(change: ChangeOf<'image.put'>): Promise<Answer> {
        const item: ItemRef = { kind: 'image', key: change.image.id };
        const current = await this.store.image(change.image.id);
        // A placeholder holds only a marker: it has no version to lose to.
        const held = current?.record ? current : null;
        const effectiveAt = this.effectiveAt(change, [placedOf(held)]);
        const decision = decidePut(currentOf(held), null, effectiveAt);
        if (decision.outcome === 'apply')
            await this.store.putImage(change.image, await this.version(effectiveAt, change.id));
        return { id: change.id, outcome: outcomeOf(decision), item };
    }

    private async putPolygon(change: ChangeOf<'polygon.put'>, index: number): Promise<Answer> {
        const { polygon } = change;
        const item: ItemRef = { kind: 'polygon', key: polygon.id };
        const current = await this.store.polygon(polygon.id);
        if (current !== null && current.imageId !== polygon.imageId) throw SyncErrors.polygonImageChanged(index);
        const image = await this.store.image(polygon.imageId);
        const marker = image?.polygonsCleared ?? null;
        const effectiveAt = this.effectiveAt(change, [placedOf(current), marker]);
        const decision = decidePut(currentOf(current), marker?.at ?? null, effectiveAt);
        const wasLive = current !== null && !current.removed;
        if (decision.outcome === 'superseded') {
            if (decision.by === 'marker' && marker !== null && current?.removed !== true) {
                await this.tombstonePolygon(
                    polygon.id,
                    polygon.imageId,
                    wasLive,
                    await this.version(marker.at, change.id),
                );
            }
            return { id: change.id, outcome: 'superseded', item };
        }
        // FR-027: the image would become annotated while the account already holds the most it may.
        const annotatesImage = !wasLive && (image?.livePolygons ?? 0) === 0;
        if (annotatesImage && (await this.store.annotatedImageCount()) >= MAX_ANNOTATED_IMAGES) {
            return { id: change.id, outcome: 'over-quota' };
        }
        // The change carries its image, so the order of changes never matters; an existing image stays.
        if (!image?.record) await this.store.putImage(change.image, await this.version(effectiveAt, change.id));
        // FR-026: created no later than it changed, as every device reads it — a change made, on its device's
        // clock, before the polygon it carries was created still stores a readable polygon (owner 2026-12-05).
        const createdAt = Math.min(rebase(this.clock, polygon.createdAt), effectiveAt);
        const record = { ...polygon, createdAt, changedAt: effectiveAt };
        await this.store.putPolygon(record, await this.version(effectiveAt, change.id));
        if (!wasLive) await this.store.addLivePolygons(polygon.imageId, 1);
        this.touchedImages.add(polygon.imageId);
        return { id: change.id, outcome: 'applied', item };
    }

    private async removePolygon(change: ChangeOf<'polygon.remove'>): Promise<Answer> {
        const item: ItemRef = { kind: 'polygon', key: change.polygonId };
        const current = await this.store.polygon(change.polygonId);
        // A polygon never changes image: the stored one is the truth.
        const imageId = current?.imageId ?? change.imageId;
        const marker = (await this.store.image(imageId))?.polygonsCleared ?? null;
        const effectiveAt = this.effectiveAt(change, [placedOf(current), marker]);
        const decision = decideRemove(currentOf(current), effectiveAt);
        if (decision.outcome === 'apply') {
            const wasLive = current !== null && !current.removed;
            await this.tombstonePolygon(change.polygonId, imageId, wasLive, await this.version(effectiveAt, change.id));
        }
        return { id: change.id, outcome: outcomeOf(decision), item };
    }

    /** FR-012: moves the image's marker and tombstones every live polygon of it made before. */
    private async clearImage(change: ChangeOf<'image.clear'>): Promise<Answer> {
        const marker: Marker | null = (await this.store.image(change.imageId))?.polygonsCleared ?? null;
        const live = await this.store.livePolygons(change.imageId);
        const effectiveAt = this.effectiveAt(change, [marker, ...live.map(placedOf)]);
        const decision = decideClear(marker?.at ?? null, effectiveAt);
        if (decision.outcome === 'apply') {
            for (const polygon of live) {
                if (isClearedBy(polygon.effectiveAt, effectiveAt)) {
                    await this.tombstonePolygon(
                        polygon.key,
                        change.imageId,
                        true,
                        await this.version(effectiveAt, change.id),
                    );
                }
            }
            await this.store.markPolygonsCleared(change.imageId, { at: effectiveAt, seq: await this.store.nextSeq() });
        }
        return { id: change.id, outcome: outcomeOf(decision), item: null };
    }

    private async tombstonePolygon(
        polygonId: string,
        imageId: string,
        wasLive: boolean,
        version: NewVersion,
    ): Promise<void> {
        await this.store.removePolygon(polygonId, imageId, version);
        if (wasLive) await this.store.addLivePolygons(imageId, -1);
    }

    // --- caps (FR-006, FR-026) -------------------------------------------------

    /** More than 100 live phrases: the least recently changed become tombstones at their own time. */
    private async capPhrases(cause: string): Promise<void> {
        const live = await this.store.livePhrases();
        const excess = live.length - MAX_PHRASES;
        if (excess <= 0) return;
        for (const phrase of live.slice(0, excess)) {
            await this.store.removePhrase(phrase.key, {
                seq: await this.store.nextSeq(),
                effectiveAt: phrase.effectiveAt,
                changeId: cause,
            });
        }
    }

    /** More than 20 live polygons on an image: the least recently changed go, and the push names the image. */
    private async capPolygons(imageId: string, cause: string): Promise<Trimmed[]> {
        const live = await this.store.livePolygons(imageId);
        const excess = live.length - MAX_POLYGONS_PER_IMAGE;
        if (excess <= 0) return [];
        for (const polygon of live.slice(0, excess)) {
            const version = { seq: await this.store.nextSeq(), effectiveAt: polygon.effectiveAt, changeId: cause };
            await this.tombstonePolygon(polygon.key, imageId, true, version);
        }
        const title = (await this.store.image(imageId))?.record?.title;
        return [title === undefined ? { imageId } : { imageId, title }];
    }

    private async resultOf(answer: Answer): Promise<ChangeResult> {
        if (answer.outcome === 'over-quota') return { id: answer.id, outcome: 'over-quota' };
        const record = answer.item === null ? null : await this.store.record(answer.item);
        return record === null
            ? { id: answer.id, outcome: answer.outcome }
            : { id: answer.id, outcome: answer.outcome, record };
    }
}

/** Push and pull of the account's synced copy (ADR-0009, plan § API contract). */
@Injectable()
export class SyncService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(SyncService.name);
    private sweepTimer: NodeJS.Timeout | undefined;

    constructor(
        private readonly repo: SyncRepository,
        private readonly clock: Clock,
        @Inject(SYNC_DATA_VERSIONS) private readonly versions: SyncDataVersions,
        private readonly limiter: SyncPushLimiter,
    ) {}

    onModuleInit(): void {
        this.sweepTimer = setInterval(() => {
            // A receipt sweep reads and writes timestamps only: its error message and stack carry no user data.
            this.sweepReceipts().catch((error: unknown) =>
                this.logger.error(
                    `Receipt sweep failed: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`,
                    error instanceof Error ? error.stack : undefined,
                ),
            );
        }, RECEIPT_SWEEP_INTERVAL_MS);
        this.sweepTimer.unref();
    }

    onModuleDestroy(): void {
        clearInterval(this.sweepTimer);
    }

    /**
     * FR-015 (ADR-0009): deletes the receipts older than 90 days. Only
     * receipts — the items and their tombstones stay for the account's life
     * (FR-025); a change repeated after its receipt is gone applies the same
     * whole-item state again, which changes nothing.
     */
    async sweepReceipts(): Promise<number> {
        const swept = await this.repo.deleteReceiptsBefore(this.clock.now().getTime() - RECEIPT_TTL_MS);
        if (swept > 0) this.logger.log(`Swept ${swept} receipt(s) older than 90 days`);
        else this.logger.debug('Receipt sweep: nothing older than 90 days');
        return swept;
    }

    /**
     * FR-008, FR-011, FR-012, FR-014, FR-015, FR-019, FR-026, FR-027: applies
     * a batch of changes in one transaction and answers each of them.
     */
    async push(accountId: string, input: PushChanges): Promise<PushResult> {
        // FR-014, FR-026 (owner 2026-12-05, QA re-test 2): a change still more than a day ahead once rebased onto
        // the server's clock is refused like any other invalid field — before the push counts against the
        // account's rate. A device's clock itself may be off by any amount.
        const ahead = timesAhead(input);
        if (ahead.length > 0) throw SyncErrors.timesAhead(ahead);
        const gate = this.limiter.take(accountId);
        if (!gate.allowed) {
            this.logger.warn(`Push for account ${accountId} refused: over the push rate limit`);
            throw SyncErrors.tooManyPushes(gate.retryAfterMs);
        }
        this.checkDataVersion(accountId, input.dataVersion);
        const clock = pushClockOf(this.clock.now().getTime(), input.sentAt);
        const { result, seqBefore, seqAfter } = await this.repo.transaction(
            accountId,
            async store => {
                const batch = await PushBatch.start(store, clock);
                const answered = await batch.run(input.changes);
                return { result: answered, seqBefore: batch.seqBefore, seqAfter: await store.lastSeq() };
            },
            'sync.push',
        );
        this.logPush(accountId, result.results, seqBefore, seqAfter);
        return { ...result, serverTime: clock.receivedAt, dataVersion: this.versions.current };
    }

    /**
     * FR-003, FR-009, FR-026: every record — live or tombstone — with
     * `seq > since`, in `seq` order, at most `limit`. The last page's cursor
     * is the account's latest `seq`, so a device that read it has seen every
     * version up to there, the range markers without records included
     * (their `seq` then floors its next changes, ADR-0009).
     */
    async pull(accountId: string, query: PullQuery): Promise<PullResult> {
        this.checkDataVersion(accountId, query.dataVersion);
        const serverTime = this.clock.now().getTime();
        const page = await this.repo.transaction(
            accountId,
            async store => {
                const lastSeq = await store.lastSeq();
                if (query.since > lastSeq) throw SyncErrors.cursorAhead();
                const found = await store.recordsAfter(query.since, query.limit + 1);
                const hasMore = found.length > query.limit;
                const records = hasMore ? found.slice(0, query.limit) : found;
                const cursor = hasMore ? (records.at(-1)?.seq ?? query.since) : lastSeq;
                const quota = { annotatedImages: await store.annotatedImageCount(), limit: MAX_ANNOTATED_IMAGES };
                return { records, cursor, hasMore, quota };
            },
            'sync.pull',
        );
        this.logger.log(`Pull for account ${accountId}: ${page.records.length} record(s) after seq ${query.since}`);
        return { ...page, serverTime, dataVersion: this.versions.current };
    }

    /** FR-026: a device speaks a data version this server can answer in, or learns which way to move. */
    private checkDataVersion(accountId: string, dataVersion: number): void {
        if (dataVersion > this.versions.current) {
            this.logger.warn(
                `Refused data version ${dataVersion} for account ${accountId}: newer than ${this.versions.current}`,
            );
            throw SyncErrors.serverOutdated();
        }
        if (dataVersion < this.versions.oldest) {
            this.logger.warn(
                `Refused data version ${dataVersion} for account ${accountId}: older than ${this.versions.oldest}`,
            );
            throw SyncErrors.clientOutdated(this.versions.current);
        }
    }

    /** Counts and the seq range only — never phrases, titles or vertices (plan § Edge cases, «Logged»). */
    private logPush(accountId: string, results: readonly ChangeResult[], seqBefore: number, seqAfter: number): void {
        const count = (outcome: ChangeResult['outcome']): number =>
            results.filter(result => result.outcome === outcome).length;
        const range = seqAfter > seqBefore ? `seq ${seqBefore + 1}–${seqAfter}` : 'no new seq';
        this.logger.log(
            `Push for account ${accountId}: ${count('applied')} applied, ${count('superseded')} superseded, ` +
                `${count('over-quota')} over quota; ${range}`,
        );
    }
}
