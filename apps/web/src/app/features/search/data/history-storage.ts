import { inject, Injectable } from '@angular/core';

import { HISTORY_CONFIG } from '../../../core/config/history-config.token';
import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage } from '../../../core/storage/browser-storage';

import { RememberedQuery } from './history.models';
import { persistedHistorySchema } from './history.schemas';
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
    private readonly logger = inject(AppLogger);

    load(): RememberedQuery[] {
        const raw = this.storage.get(this.config.storageKey);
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

        return parsed.data.entries.flatMap(entry =>
            entry === null
                ? []
                : [
                      {
                          phrase: entry.phrase,
                          words: splitWords(entry.phrase),
                          firstUsedAt: entry.firstUsedAt,
                          lastUsedAt: entry.lastUsedAt,
                          useCount: entry.useCount,
                          openCount: entry.openCount,
                          lastMatchCount: entry.lastMatchCount,
                      },
                  ],
        );
    }

    save(entries: readonly RememberedQuery[]): void {
        const payload = { version: 1, entries: entries.map(({ words: _words, ...rest }) => rest) };
        this.storage.set(this.config.storageKey, JSON.stringify(payload));
    }
}
