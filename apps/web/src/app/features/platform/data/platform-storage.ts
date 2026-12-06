import { inject, Injectable } from '@angular/core';
import { filter, map, Observable } from 'rxjs';

import { BrowserStorage } from '../../../core/storage/browser-storage';

/** Device key of the version whose notice was dismissed (docs/specs/platform/pwa/plan.md «Device keys»). */
export const DISMISSED_VERSION_KEY = 'nasa-search.app.dismissed-version';

/** Device key of a clear of the saved content that failed and is owed to the next start (FR-025). */
export const CLEAR_OWED_KEY = 'nasa-search.offline.clear-owed.v1';

/** FR-014: the dismissed version — read, written, and heard from the other tabs. FR-025: a clear still owed. */
@Injectable({ providedIn: 'root' })
export class PlatformStorage {
    private readonly storage = inject(BrowserStorage);

    dismissedVersion(): string | null {
        return this.storage.get(DISMISSED_VERSION_KEY);
    }

    dismiss(version: string): void {
        this.storage.set(DISMISSED_VERSION_KEY, version);
    }

    /** FR-025: the saved content of an ended session could not be cleared; the next start tries again. */
    markClearOwed(): void {
        this.storage.set(CLEAR_OWED_KEY, JSON.stringify({ at: Date.now() }));
    }

    isClearOwed(): boolean {
        return this.storage.get(CLEAR_OWED_KEY) !== null;
    }

    settleClearOwed(): void {
        this.storage.remove(CLEAR_OWED_KEY);
    }

    /** Another tab dismissed the notice of a version. */
    readonly dismissedElsewhere$: Observable<string> = this.storage.changes(DISMISSED_VERSION_KEY).pipe(
        filter(change => change === 'written'),
        map(() => this.dismissedVersion()),
        filter((version): version is string => version !== null),
    );
}
