import { inject, Injectable, Injector } from '@angular/core';

import { AppLogger } from '../../../core/logging/app-logger';
import { describeError } from '../../../core/logging/describe-error';

/** Long enough to read twice; the snack bar's live region announces it once. */
const NOTICE_DURATION_MS = 6000;

/**
 * Says what happened to the session in a polite snack bar (FR-010, sync
 * FR-017/FR-024). The account state is eager — the header needs it from
 * start-up — but a notice is rare, so the snack bar (with the overlay and
 * button code it brings) is loaded on the first one, not in the initial
 * bundle (plan «Web › Edge cases & security»: initial bundle).
 */
@Injectable({ providedIn: 'root' })
export class AccountNotices {
    private readonly injector = inject(Injector);
    private readonly logger = inject(AppLogger);

    async show(message: string): Promise<void> {
        try {
            const { MatSnackBar } = await import('@angular/material/snack-bar');
            this.injector
                .get(MatSnackBar)
                .open(message, 'Close', { duration: NOTICE_DURATION_MS, politeness: 'polite' });
        } catch (error: unknown) {
            // The state already says it (header, sign-in notice); a lost toast must not break the flow.
            this.logger.warn('Account notice could not be shown', { error: describeError(error) });
        }
    }
}
