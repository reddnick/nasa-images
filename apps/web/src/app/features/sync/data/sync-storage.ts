import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { SYNC_CONFIG } from '../../../core/config/sync-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage, StorageChange } from '../../../core/storage/browser-storage';

import { CombineSummary, OutboxEntry, StagedCombine, SyncMeta, SyncNotice } from './sync.models';
import { combineSummarySchema, outboxEntrySchema, syncMetaSchema, syncNoticeSchema } from './sync.schemas';

/** The meta a device starts from before its first sync. */
const FIRST_META: SyncMeta = {
    version: 1,
    owner: null,
    cursor: 0,
    phase: 'ready',
    status: { status: 'off' },
    lastSuccessAt: null,
    quotaNoticeShown: false,
};

/**
 * Sync's door to the browser profile (plan «Device storage»), through the
 * shared `BrowserStorage`: the meta under one key, and every queued change
 * under a key of its own — one synchronous `setItem` that no other tab
 * overwrites, so changes from several tabs never lose each other (FR-015,
 * FR-019). Everything read back is validated; what fails is dropped and
 * logged, never thrown.
 */
@Injectable({ providedIn: 'root' })
export class SyncStorage {
    private readonly storage = inject(BrowserStorage);
    private readonly config = inject(SYNC_CONFIG);
    private readonly logger = inject(AppLogger);

    private get noticeKey(): string {
        return `${this.config.storageKey}.combined-notice`;
    }

    private get pushNoticePrefix(): string {
        return `${this.config.storageKey}.notice.`;
    }

    private get outboxPrefix(): string {
        return `${this.config.storageKey}.outbox.`;
    }

    /**
     * `null` when there is none, or when it cannot be read — then it is logged
     * and left in place, so a newer version of the app can still read it.
     */
    loadMeta(): SyncMeta | null {
        const raw = this.storage.get(this.config.storageKey);
        if (raw === null) return null;
        const parsed = syncMetaSchema.safeParse(parseJson(raw));
        if (!parsed.success) {
            this.logger.warn('Stored sync state is unreadable; starting as if there were none', {
                issues: parsed.error.issues.length,
            });
            return null;
        }
        return parsed.data;
    }

    /** `false` when the browser refused it: it lives in memory until the page closes (FR-020 says so). */
    saveMeta(meta: SyncMeta): boolean {
        return this.write(this.config.storageKey, JSON.stringify(meta));
    }

    /**
     * FR-017: a meta that must land whole — it reaches the browser profile, or nothing changed
     * (`false`, not even in memory).
     */
    replaceMeta(meta: SyncMeta): boolean {
        return this.storage.trySet(this.config.storageKey, JSON.stringify(meta));
    }

    /** The notices go with the meta: they name the account's images (FR-021). */
    removeMeta(): void {
        this.storage.remove(this.noticeKey);
        for (const key of this.storage.keys(this.pushNoticePrefix)) this.storage.remove(key);
        this.storage.remove(this.config.storageKey);
    }

    /**
     * FR-007 (QA 2026-12-05 BUG 1): what a finished combine added, until a page the user sees says
     * so — the leading page that combined is often in the background. A key of its own, written
     * only here and removed only by `takeCombinedNotice`: the leader's meta writes, made from a read
     * that may be older than another page's take, can never bring it back (verify 2026-12-05).
     */
    saveCombinedNotice(summary: CombineSummary): boolean {
        return this.write(this.noticeKey, JSON.stringify(summary));
    }

    /** The notice, removed as it is read, so one page says it; an unreadable one is removed as none, and logged. */
    takeCombinedNotice(): CombineSummary | null {
        const raw = this.storage.get(this.noticeKey);
        if (raw === null) return null;
        this.storage.remove(this.noticeKey);
        const parsed = combineSummarySchema.safeParse(parseJson(raw));
        if (parsed.success) return parsed.data;
        this.logDroppedNotices(1);
        return null;
    }

    /** FR-019: another tab left a combine notice (or took it). */
    combinedNoticeChanges(): Observable<StorageChange> {
        return this.storage.changes(this.noticeKey);
    }

    /**
     * FR-015, FR-020 (owner 2026-12-05: "Yes, to the visible tab"): what a push did, until a page the user
     * sees says it — the leading page that pushed is often in the background. One key per notice, written
     * once here and removed only by `takeNotices`, never in the meta (whose writes race, verify 2026-12-05).
     */
    saveNotice(notice: SyncNotice): boolean {
        return this.write(`${this.pushNoticePrefix}${notice.id}`, JSON.stringify(notice));
    }

    /** Every notice waiting, oldest first, removed as read so one page says each; unreadable ones are dropped, logged. */
    takeNotices(): SyncNotice[] {
        const notices: SyncNotice[] = [];
        let dropped = 0;
        for (const key of this.storage.keys(this.pushNoticePrefix)) {
            const raw = this.storage.get(key);
            this.storage.remove(key);
            const parsed = raw === null ? null : syncNoticeSchema.safeParse(parseJson(raw));
            if (parsed?.success) notices.push(parsed.data);
            else if (raw !== null) dropped += 1;
        }
        this.logDroppedNotices(dropped);
        return notices.sort((a, b) => a.at - b.at);
    }

    /** FR-019: another tab left a notice (or took one). */
    noticeChanges(): Observable<void> {
        return this.storage.changesUnder(this.pushNoticePrefix);
    }

    /**
     * FR-005: the combined copy and its changes, with `phase: 'combining'`, in
     * one write before anything else is touched — a reload half-way repeats
     * the copy, never the summing. `false` when the browser cannot hold it
     * («Large first sync»): the meta is then as it was, and nothing of the
     * combine stays behind in memory. Without any browser storage the whole
     * app lives in memory, and so does the combine.
     */
    stage(staged: StagedCombine): boolean {
        // A copy hidden for its owner (FR-017) is inside `staged` now: the meta never holds it twice.
        const { hidden: _hidden, ...base } = this.loadMeta() ?? FIRST_META;
        const meta: SyncMeta = { ...base, phase: 'combining', status: { status: 'combining' }, staged };
        return this.replaceMeta(meta);
    }

    /** FR-015: one change, under its own key. `false` when the browser refused it (kept in memory). */
    putEntry(entry: OutboxEntry): boolean {
        return this.write(this.entryKey(entry.change.id), JSON.stringify(entry));
    }

    /**
     * Every queued change of this profile, whichever tab or account made it.
     * An entry that cannot be read can never be sent: it is removed, and the
     * count is logged.
     */
    loadOutbox(): OutboxEntry[] {
        const entries: OutboxEntry[] = [];
        let dropped = 0;
        for (const key of this.storage.keys(this.outboxPrefix)) {
            const raw = this.storage.get(key);
            const parsed = raw === null ? null : outboxEntrySchema.safeParse(parseJson(raw));
            if (parsed?.success) {
                entries.push(parsed.data);
            } else {
                dropped += 1;
                this.storage.remove(key);
            }
        }
        if (dropped > 0) this.logger.warn('Unreadable queued sync changes were dropped', { dropped });
        return entries;
    }

    /** FR-015: the account has answered these changes. */
    removeEntries(changeIds: readonly string[]): void {
        for (const id of changeIds) this.storage.remove(this.entryKey(id));
    }

    /** FR-021, FR-024: every queued change goes. */
    clearOutbox(): void {
        for (const key of this.storage.keys(this.outboxPrefix)) this.storage.remove(key);
    }

    /** FR-019: another tab of this profile wrote the meta (the leader's status, a sign-out). */
    metaChanges(): Observable<StorageChange> {
        return this.storage.changes(this.config.storageKey);
    }

    /** FR-019: another tab of this profile queued a change or saw one answered. */
    outboxChanges(): Observable<void> {
        return this.storage.changesUnder(this.outboxPrefix);
    }

    /**
     * A write that reached the browser profile — or there is no profile, and the whole app lives in
     * memory by design. `false` only when the browser refused it.
     */
    private write(key: string, value: string): boolean {
        return this.storage.set(key, value) || !this.storage.isAvailable;
    }

    /** Review 2026-12-05: a notice nobody can read is removed and not said — never silently. */
    private logDroppedNotices(dropped: number): void {
        if (dropped > 0) this.logger.warn('Unreadable sync notices were dropped', { dropped });
    }

    private entryKey(changeId: string): string {
        return `${this.outboxPrefix}${changeId}`;
    }
}

function parseJson(raw: string): unknown {
    try {
        return JSON.parse(raw);
    } catch {
        return undefined;
    }
}
