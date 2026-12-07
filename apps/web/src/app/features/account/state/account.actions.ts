import { createActionGroup, emptyProps, props } from '@ngrx/store';

import type { SessionLossReason } from '../../../core/auth/session-events';
import { AccountError } from '../data/account-errors';
import { Account, DeletionConfirmation } from '../data/account.models';

import type { AbsentReason, OperationName } from './account.reducer';

/**
 * Events of the account feature (ADR-0002, auth/accounts plan «Web › State»).
 * They are also the seam sync listens to (sign-in, sign-out, session lost,
 * deletion). A submitted action carries a password only to its effect: the
 * reducer never copies it and the devtools sanitizer redacts it (FR-018).
 */
/**
 * Why another tab said the session ended (FR-010, changed 2026-12-05): lost while in use, or the account
 * deleted there.
 */
export type SessionEndedElsewhere = SessionLossReason | 'deleted-here';

export const accountActions = createActionGroup({
    source: 'Account',
    events: {
        // Who is signed in (FR-008, FR-009, FR-010).
        'Session Check Requested': emptyProps(),
        'Session Confirmed': props<{ account: Account }>(),
        'Session Absent': props<{ reason: AbsentReason }>(),
        'Session Check Failed': props<{ error: AccountError }>(),
        /** FR-025: the automatic re-check of an account found unavailable — silent, unlike a requested one. */
        'Session Recheck Due': emptyProps(),
        /** The server stopped accepting the session while in use (sync FR-017, FR-024). */
        'Session Lost': props<{ reason: 'session-expired' | 'account-deleted' }>(),
        /**
         * Another tab of this profile signed in or out; this one asks the server (FR-010). `ended`: the
         * other tab found the session ended (expired, ended elsewhere, account gone) — what an absence
         * the server confirms is then said as (changed 2026-12-05); `null` for anything else.
         */
        'Session Changed Elsewhere': props<{ ended: SessionEndedElsewhere | null }>(),

        // Sign-in (FR-007, FR-011, FR-012).
        'Sign In Submitted': props<{ email: string; password: string; returnUrl: string | null }>(),
        'Sign In Succeeded': props<{ account: Account; returnUrl: string | null }>(),
        'Sign In Failed': props<{ error: AccountError }>(),
        'Sign In Cancelled': emptyProps(),

        // Sign-up (FR-001–FR-004).
        'Sign Up Submitted': props<{ email: string; password: string; returnUrl: string | null }>(),
        'Sign Up Succeeded': props<{ account: Account; returnUrl: string | null }>(),
        'Sign Up Failed': props<{ error: AccountError }>(),
        'Sign Up Cancelled': emptyProps(),

        // Sign-out (FR-010) and every other device (FR-013).
        'Sign Out Requested': emptyProps(),
        /** Sync FR-022: a sign-out check said no — the user waits for their changes; still signed in. */
        'Sign Out Cancelled': emptyProps(),
        'Signed Out': emptyProps(),
        'Sign Out Failed': props<{ error: AccountError }>(),
        'Sign Out Others Requested': emptyProps(),
        'Sign Out Others Succeeded': emptyProps(),
        'Sign Out Others Failed': props<{ error: AccountError }>(),

        // Password change (FR-015).
        'Password Change Submitted': props<{ currentPassword: string; newPassword: string }>(),
        'Password Change Succeeded': emptyProps(),
        'Password Change Failed': props<{ error: AccountError }>(),

        // Deletion (FR-016, FR-017).
        'Deletion Submitted': props<{ confirmation: DeletionConfirmation }>(),
        'Account Deleted': props<{ way: DeletionConfirmation['confirmation'] }>(),
        'Deletion Failed': props<{ error: AccountError }>(),

        /** A form was left or edited after an error: an old result never greets a new visit. */
        'Operation Reset': props<{ operation: OperationName }>(),
    },
});
