import { inject, Injectable } from '@angular/core';

import { ANNOTATIONS_CONFIG } from '../../../core/config/annotations-config.token';
import { HISTORY_CONFIG } from '../../../core/config/history-config.token';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { AnnotationsSnapshot, AnnotationsStorage } from '../../annotations';
import { HistoryStorage, RememberedQuery } from '../../search';

import { outboxCount } from './outbox';
import { SyncStorage } from './sync-storage';
import { OutboxCount, StagedCombine, SyncMeta } from './sync.models';

/** A staged combine written out: the device copy as the stores load it, and what is queued. */
export interface FinishedCombine {
    readonly meta: SyncMeta;
    readonly phrases: RememberedQuery[];
    readonly annotations: AnnotationsSnapshot;
    readonly outbox: OutboxCount;
}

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
        this.history.save(staged.phrases.map(phrase => ({ ...phrase, words: [] })));
        this.annotations.save({ images: staged.images, polygons: staged.polygons });
        for (const entry of staged.entries) this.storage.putEntry(entry);
        const meta: SyncMeta = {
            version: 1,
            owner: staged.accountId,
            cursor: staged.cursor,
            phase: 'ready',
            status: { status: 'sending' },
            lastSuccessAt: this.storage.loadMeta()?.lastSuccessAt ?? null,
            quotaNoticeShown: false,
        };
        this.storage.saveMeta(meta);
        return {
            meta,
            phrases: this.history.load(),
            annotations: this.annotations.load(),
            outbox: outboxCount(this.storage.loadOutbox(), staged.accountId),
        };
    }

    /** FR-018, FR-021, FR-024, SC-010: the account's copy, its queued changes and sync's meta leave the device. */
    remove(): void {
        this.release();
        this.browser.remove(this.historyConfig.storageKey);
        this.browser.remove(this.annotationsConfig.storageKey);
    }

    /** Accounts FR-016 (deleted here by email): the copy stays as data without an account; sync forgets it. */
    release(): void {
        this.storage.clearOutbox();
        this.storage.removeMeta();
    }
}
