import { inject, Injectable, Injector } from '@angular/core';

import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';

/** Long enough to read twice; the snack bar's live region announces it once. */
const NOTICE_DURATION_MS = 8000;

/**
 * Says what sync did in a polite snack bar (FR-007, FR-024, FR-027). Rare,
 * so the snack bar is loaded on the first notice — the same chunk the
 * account notices load — never with the sync code.
 */
@Injectable({ providedIn: 'root' })
export class SyncNotices {
    private readonly injector = inject(Injector);
    private readonly logger = inject(AppLogger);

    /** Resolves `true` once the notice is on screen, `false` when it could not be shown (logged). */
    async show(message: string): Promise<boolean> {
        try {
            const { MatSnackBar } = await import('@angular/material/snack-bar');
            this.injector
                .get(MatSnackBar)
                .open(message, 'Close', { duration: NOTICE_DURATION_MS, politeness: 'polite' });
            return true;
        } catch (error: unknown) {
            // The indicator still says it; a lost notice must not break sync.
            this.logger.warn('Sync notice could not be shown', { error: describeError(error) });
            return false;
        }
    }
}
