import { inject, Injectable } from '@angular/core';

import { ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { HISTORY_CONFIG } from '../../../core/config/history-config.token';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { AnnotationsSnapshot, AnnotationsStorage } from '../../annotations';
import { HistoryStorage, RememberedQuery } from '../../search';

import { outboxCount } from './outbox';
import { SyncStorage } from './sync-storage';
import { HiddenCopy, OutboxCount, StagedCombine, SyncMeta, SyncPhase } from './sync.models';

/** A staged combine written out: the device copy as the stores load it, and what is queued. */
export interface FinishedCombine {
    readonly meta: SyncMeta;
    readonly phrases: RememberedQuery[];
    readonly annotations: AnnotationsSnapshot;
    readonly outbox: OutboxCount;
    /** `false`: the browser refused a write — that part lives in memory until the page closes (FR-020). */
    readonly isStored: boolean;
}

/** What the stores show right now: written before the copy is hidden, so the newest state is the one kept. */
export interface ShownCopy {
    readonly phrases: readonly RememberedQuery[];
    readonly annotations: AnnotationsSnapshot;
}

/** An account's hidden copy (FR-017), read by the tier 1 rules. */
export interface HiddenCopyContent {
    readonly owner: string;
    readonly cursor: number;
    readonly phrases: RememberedQuery[];
    readonly annotations: AnnotationsSnapshot;
}

const SESSION_EXPIRED: SyncPhase = { status: 'failed', reason: 'session-expired', retryAt: null };

/**
 * The device copy as a whole (plan «Device storage», «Session reconcile»):
 * a staged combine becomes the device's copy, and the account's copy leaves
 * the device at sign-out (FR-021) or deletion (FR-024). Through the tier 1
 * storages and the browser profile only — the stores learn of it from the
 * effects (`hydrated`).
 */
@Injectable({ providedIn: 'root' })
export class SyncDeviceCopy {
    private readonly storage = inject(SyncStorage);
    private readonly browser = inject(BrowserStorage);
    private readonly history = inject(HistoryStorage);
    private readonly annotations = inject(AnnotationsStorage);
    private readonly historyConfig = inject(HISTORY_CONFIG);
    private readonly annotationsConfig = inject(ANNOTATIONS_CONFIG);

    /**
     * FR-005: the staged copy becomes the tier 1 keys, its changes the
     * outbox, and the meta says the copy is the account's. Every write is
     * the same whatever ran before, so a reload half-way repeats it safely.
     * The copy is read back through the tier 1 storages, which derive what
     * they derive (`words`) and drop what they cannot read.
     */
    finishCombine(staged: StagedCombine): FinishedCombine {
        // `save` keeps the phrase record and drops `words`; the history derives them on load.
        const writes = [
            this.history.save(staged.phrases.map(phrase => ({ ...phrase, words: [] }))) || !this.browser.isAvailable,
            this.annotations.save({ images: staged.images, polygons: staged.polygons }) || !this.browser.isAvailable,
            ...staged.entries.map(entry => this.storage.putEntry(entry)),
        ];
        const meta: SyncMeta = {
            version: 1,
            owner: staged.accountId,
            cursor: staged.cursor,
            phase: 'ready',
            status: { status: 'sending' },
            lastSuccessAt: this.storage.loadMeta()?.lastSuccessAt ?? null,
            quotaNoticeShown: false,
        };
        // Before the meta: a page that hears of the meta finds the notice already there.
        writes.push(this.storage.saveCombinedNotice(staged.summary));
        writes.push(this.storage.saveMeta(meta));
        return {
            meta,
            phrases: this.history.load(),
            annotations: this.annotations.load(),
            outbox: outboxCount(this.storage.loadOutbox(), staged.accountId),
            isStored: writes.every(Boolean),
        };
    }

    /**
     * FR-017: the profile holds an account's copy, shown, being combined or hidden — read from the
     * stored meta, the only word on it before the session is known. Until sync knows the session,
     * nothing of it may be shown.
     */
    holdsAccountCopy(): boolean {
        const meta = this.storage.loadMeta();
        return meta !== null && (meta.owner !== null || meta.staged !== undefined || meta.hidden !== undefined);
    }

    /**
     * FR-017 (changed 2026-12-04): the session of the copy's owner ended — the copy stays on the
     * device but is hidden: its two stored documents move, verbatim, into the meta (one write, so a
     * reload half-way never shows them as data without an account), and the device is left as one
     * without an account. `shown` is what the stores show, written first; `null` when they show
     * nothing yet (the copy was never shown on this page). `false`: the browser cannot hold the
     * copy twice for the moment it moves — nothing changed.
     */
    hide(shown: ShownCopy | null): boolean {
        const meta = this.storage.loadMeta();
        if (meta === null || meta.owner === null) return true;
        if (shown) {
            this.history.save(shown.phrases);
            this.annotations.save(shown.annotations);
        }
        const hidden: HiddenCopy = {
            owner: meta.owner,
            cursor: meta.cursor,
            lastSuccessAt: meta.lastSuccessAt,
            quotaNoticeShown: meta.quotaNoticeShown,
            history: this.browser.get(this.historyConfig.storageKey),
            annotations: this.browser.get(this.annotationsConfig.storageKey),
        };
        const next: SyncMeta = {
            version: 1,
            owner: null,
            cursor: 0,
            phase: 'ready',
            status: SESSION_EXPIRED,
            lastSuccessAt: meta.lastSuccessAt,
            quotaNoticeShown: false,
            hidden,
        };
        if (!this.storage.replaceMeta(next)) return false;
        this.removeShown();
        return true;
    }

    /**
     * A hide the page left between its two steps: the account's documents, still stored next to
     * their hidden copy, are removed. Anything else stored there was made since, without an account.
     */
    finishHide(): void {
        const hidden = this.storage.loadMeta()?.hidden;
        if (!hidden) return;
        const documents: [string, string | null][] = [
            [this.historyConfig.storageKey, hidden.history],
            [this.annotationsConfig.storageKey, hidden.annotations],
        ];
        for (const [key, document] of documents) {
            if (document !== null && this.browser.get(key) === document) this.browser.remove(key);
        }
    }

    /** FR-017: the hidden copy, if there is one, read by the tier 1 rules. */
    hiddenCopy(): HiddenCopyContent | null {
        const hidden = this.storage.loadMeta()?.hidden;
        if (!hidden) return null;
        return {
            owner: hidden.owner,
            cursor: hidden.cursor,
            phrases: this.history.read(hidden.history),
            annotations: this.annotations.read(hidden.annotations),
        };
    }

    /**
     * FR-017: the owner signed in again and nothing was made meanwhile — the hidden documents
     * return, verbatim, then the meta says the copy is the owner's again (in that order: a reload
     * half-way still finds the copy hidden). `null` when nothing is hidden.
     */
    unhide(): FinishedCombine | null {
        const hidden = this.storage.loadMeta()?.hidden;
        if (!hidden) return null;
        const writes = [
            this.putDocument(this.historyConfig.storageKey, hidden.history),
            this.putDocument(this.annotationsConfig.storageKey, hidden.annotations),
        ];
        const meta: SyncMeta = {
            version: 1,
            owner: hidden.owner,
            cursor: hidden.cursor,
            phase: 'ready',
            status: { status: 'sending' },
            lastSuccessAt: hidden.lastSuccessAt,
            quotaNoticeShown: hidden.quotaNoticeShown,
        };
        writes.push(this.storage.saveMeta(meta));
        return {
            meta,
            phrases: this.history.load(),
            annotations: this.annotations.load(),
            outbox: outboxCount(this.storage.loadOutbox(), hidden.owner),
            isStored: writes.every(Boolean),
        };
    }

    /** The copy as the browser profile holds it now, read by the tier 1 rules. */
    read(): { readonly phrases: RememberedQuery[]; readonly annotations: AnnotationsSnapshot } {
        return { phrases: this.history.load(), annotations: this.annotations.load() };
    }

    /**
     * FR-018, FR-021, FR-024, SC-010: the account's copy, its queued changes and sync's meta leave the device.
     * The copy goes first: a page that sees the meta gone (another tab, a reload half-way) never finds
     * the account's data left behind as data without an account (QA 2026-12-05 BUG 1).
     */
    remove(): void {
        this.removeShown();
        this.release();
    }

    /** Accounts FR-016 (deleted here by email): the copy stays as data without an account; sync forgets it. */
    release(): void {
        this.storage.clearOutbox();
        this.storage.removeMeta();
    }

    private removeShown(): void {
        this.browser.remove(this.historyConfig.storageKey);
        this.browser.remove(this.annotationsConfig.storageKey);
    }

    private putDocument(key: string, document: string | null): boolean {
        if (document === null) {
            this.browser.remove(key);
            return true;
        }
        return this.browser.set(key, document) || !this.browser.isAvailable;
    }
}
