import { inject, Injectable } from '@angular/core';

import { OFFLINE_CONFIG } from '../../../core/config/offline-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';
import { OfflineStore } from '../../../core/offline/offline-store';
import { offlineKey } from '../../../core/offline/offline.models';

import { savedResultsSchema } from './saved-results.schemas';
import { SearchBatch } from './search.models';

/** A phrase's saved first batch and the time it was fetched (FR-007, FR-009). */
export interface SavedBatch {
    readonly batch: SearchBatch;
    /** Epoch ms of the fetch — the response's `Date`, else the receive time. */
    readonly savedAt: number;
}

/**
 * The search domain's door to the Offline Store (FR-007, FR-008, FR-017): the first batch of a
 * phrase, saved with its fetch time and the thumbnails of its rows, read back only while it is at
 * most 7 days old and still readable. Nothing here throws; "not saved" and "nothing saved" are
 * answers, not errors (FR-027).
 */
@Injectable({ providedIn: 'root' })
export class SavedResults {
    private readonly store = inject(OfflineStore);
    private readonly config = inject(OFFLINE_CONFIG);
    private readonly logger = inject(AppLogger);

    /** FR-007, FR-008: only a first batch is saved; `false` when it was not. */
    async save(batch: SearchBatch, fetchedAt: number): Promise<boolean> {
        if (batch.page !== 1) return false;
        const thumbnails = batch.results.flatMap(result => (result.thumbnailUrl === null ? [] : [result.thumbnailUrl]));
        const payload = JSON.stringify({ phrase: batch.phrase, total: batch.total, results: batch.results });
        const outcome = await this.store.put(
            { kind: 'results', key: offlineKey.results(batch.phrase), savedAt: fetchedAt, thumbnails },
            payload,
        );
        return outcome === 'saved';
    }

    /** The saved first batch of `phrase` (normalised), or `null` when none is saved, too old or unreadable. */
    async read(phrase: string): Promise<SavedBatch | null> {
        const key = offlineKey.results(phrase);
        const record = await this.store.read(key);
        if (!record) return null;
        if (record.entry.savedAt < Date.now() - this.config.resultsMaxAgeMs) {
            await this.store.remove([key]);
            return null;
        }
        const batch = typeof record.payload === 'string' ? this.parse(record.payload, phrase) : null;
        if (!batch) {
            await this.store.remove([key]);
            return null;
        }
        return { batch, savedAt: record.entry.savedAt };
    }

    /** FR-008: keeps the saved results of these phrases only (the 20 most recently used of the history). */
    keepOnly(phrases: readonly string[]): Promise<boolean> {
        return this.store.keepResults(phrases);
    }

    private parse(payload: string, phrase: string): SearchBatch | null {
        let json: unknown;
        try {
            json = JSON.parse(payload);
        } catch (error: unknown) {
            this.logger.warn('Saved results were unreadable and were removed', { phrase, error: describeError(error) });
            return null;
        }
        const parsed = savedResultsSchema.safeParse(json);
        if (!parsed.success) {
            this.logger.warn('Saved results were unreadable and were removed', {
                phrase,
                error: describeError(parsed.error),
            });
            return null;
        }
        return { ...parsed.data, page: 1 };
    }
}
