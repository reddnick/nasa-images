import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { HISTORY_CONFIG } from '../../../core/config/history-config.token';
import { SEARCH_CONFIG } from '../../../core/config/search-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage, StorageChange } from '../../../core/storage/browser-storage';

import { keepMostRecentlyUsed } from './history-cap';
import { RememberedQuery } from './history.models';
import { persistedHistorySchema } from './history.schemas';
import { isTooShort, normalisePhrase } from './phrase';
import { splitWords } from './words';

/**
 * Reads and writes the query history in the browser profile (FR-021).
 * Anything unreadable — not JSON, an unknown version, a broken entry — is
 * dropped without bothering the user (FR-022); the data-quality signal goes
 * to the logger.
 */
@Injectable({ providedIn: 'root' })
export class HistoryStorage {
    private readonly storage = inject(BrowserStorage);
    private readonly config = inject(HISTORY_CONFIG);
    private readonly searchConfig = inject(SEARCH_CONFIG);
    private readonly logger = inject(AppLogger);

    load(): RememberedQuery[] {
        return this.read(this.storage.get(this.config.storageKey));
    }

    /**
     * A stored history document read by the same rules as `load` — sync FR-017 keeps an account's
     * copy aside, verbatim, while it is hidden. `null` (no document) reads as empty.
     */
    read(raw: string | null): RememberedQuery[] {
        if (raw === null) return [];

        let json: unknown;
        try {
            json = JSON.parse(raw);
        } catch (error: unknown) {
            this.logger.warn('Stored query history is not JSON; starting empty', { error });
            return [];
        }

        const parsed = persistedHistorySchema.safeParse(json);
        if (!parsed.success) {
            this.logger.warn('Stored query history has an unknown shape; starting empty', {
                issues: parsed.error.issues.length,
            });
            return [];
        }

        // FR-022 (changed 2026-12-03): a readable record is brought to the normalised identity (FR-002);
        // records that become one phrase are merged, phrases that fall under the minimum are dropped.
        const merged = new Map<string, RememberedQuery>();
        for (const entry of parsed.data.entries) {
            if (entry === null) continue;
            const phrase = normalisePhrase(entry.phrase, this.searchConfig.maxLength);
            if (isTooShort(phrase, this.searchConfig.minLength)) continue;
            const known = merged.get(phrase);
            const newer = known === undefined || entry.lastUsedAt > known.lastUsedAt;
            merged.set(phrase, {
                phrase,
                words: splitWords(phrase),
                firstUsedAt: Math.min(entry.firstUsedAt, known?.firstUsedAt ?? Infinity),
                lastUsedAt: Math.max(entry.lastUsedAt, known?.lastUsedAt ?? -Infinity),
                useCount: entry.useCount + (known?.useCount ?? 0),
                openCount: entry.openCount + (known?.openCount ?? 0),
                lastMatchCount: newer ? entry.lastMatchCount : known.lastMatchCount,
            });
        }
        const valid = [...merged.values()];
        // A tampered or oversized profile must not cost more than the cap per keystroke (review, 2026-12-03).
        const kept = keepMostRecentlyUsed(valid, this.config.maxEntries);
        if (kept.length < valid.length) {
            this.logger.warn('Stored query history exceeds the maximum; keeping the most recently used', {
                stored: valid.length,
                kept: kept.length,
            });
        }

        return kept;
    }

    /** FR-025: the saved history was changed by another tab of the same profile. */
    changes(): Observable<StorageChange> {
        return this.storage.changes(this.config.storageKey);
    }

    /**
     * Returns `true` when the history reached the browser profile, `false`
     * when it lives in memory only. Never throws: it runs inside an effect,
     * and an exception there would end every history effect for the session.
     */
    save(entries: readonly RememberedQuery[]): boolean {
        try {
            const payload = { version: 1, entries: entries.map(({ words: _words, ...rest }) => rest) };
            return this.storage.set(this.config.storageKey, JSON.stringify(payload));
        } catch (error: unknown) {
            this.logger.warn('Query history could not be saved; it stays in memory for this session', { error });
            return false;
        }
    }
}
