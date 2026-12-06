import { inject, Injectable } from '@angular/core';
import { filter, map, Observable } from 'rxjs';

import { BrowserStorage } from '../../../core/storage/browser-storage';

/** Device key of the version whose notice was dismissed (docs/specs/platform/pwa/plan.md «Device keys»). */
export const DISMISSED_VERSION_KEY = 'nasa-search.app.dismissed-version';

/** FR-014: the dismissed version — read, written, and heard from the other tabs. */
@Injectable({ providedIn: 'root' })
export class PlatformStorage {
    private readonly storage = inject(BrowserStorage);

    dismissedVersion(): string | null {
        return this.storage.get(DISMISSED_VERSION_KEY);
    }

    dismiss(version: string): void {
        this.storage.set(DISMISSED_VERSION_KEY, version);
    }

    /** Another tab dismissed the notice of a version. */
    readonly dismissedElsewhere$: Observable<string> = this.storage.changes(DISMISSED_VERSION_KEY).pipe(
        filter(change => change === 'written'),
        map(() => this.dismissedVersion()),
        filter((version): version is string => version !== null),
    );
}
