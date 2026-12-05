import { createActionGroup, emptyProps, props } from '@ngrx/store';

import { CombineSummary, DeviceCopyRemovalReason, OutboxCount, SyncError, SyncMeta } from '../data/sync.models';
import { ChangeResult, PushResult, SyncQuota, SyncRecord } from '../data/sync.schemas';

/**
 * Events of sync (ADR-0002, plan «Actions»). Counts of the outbox travel as
 * an `OutboxCount` read from storage after each write, so every tab and
 * every path (queue, answer, quota, another tab) sets the same numbers.
 */
export const syncActions = createActionGroup({
    source: 'Sync',
    events: {
        /** The stored meta and outbox were read at start-up (FR-015). */
        Started: props<{ meta: SyncMeta | null; outbox: OutboxCount }>(),
        /** An empty device took the signed-in account's copy as its own; a full pull follows (plan «Session reconcile»). */
        'Owner Adopted': props<{ accountId: string }>(),
        /** FR-005: a device with data made without an account signed in. */
        'Combine Started': emptyProps(),
        /** FR-005–FR-007: the combined copy is the device's, owned by `owner`, applied up to `cursor`. */
        'Combine Finished': props<{ summary: CombineSummary; owner: string; cursor: number; outbox: OutboxCount }>(),
        'Combine Failed': props<{ error: SyncError }>(),
        /** FR-008: the stores changed and the outbox now holds `outbox`. */
        'Changes Queued': props<{ outbox: OutboxCount }>(),
        /** The outbox changed without a new change: another tab, held entries released (FR-019, FR-027). */
        'Outbox Changed': props<{ outbox: OutboxCount }>(),
        'Push Started': emptyProps(),
        /** FR-008, FR-015: the account answered a batch; the answered records wait in the inbox. */
        'Push Succeeded': props<{
            results: readonly ChangeResult[];
            trimmed: PushResult['trimmed'];
            quota: SyncQuota;
            at: number;
            outbox: OutboxCount;
        }>(),
        'Push Failed': props<{ error: SyncError; retryAt: number | null }>(),
        /**
         * FR-015 (changed 2026-12-05): the account refused `count` changes of a batch (422); they left the
         * outbox, which now holds `outbox`. The rest of the batch is sent again, then a pull follows.
         */
        'Changes Refused': props<{ count: number; outbox: OutboxCount }>(),

        /** FR-009: fetch what other devices changed (after a push, on return, on reconnect). */
        'Pull Requested': emptyProps(),
        'Pull Started': emptyProps(),
        /** FR-009, FR-026: one validated page; its records wait in the inbox until the user is not busy (FR-010). */
        'Page Received': props<{
            records: readonly SyncRecord[];
            cursor: number;
            hasMore: boolean;
            quota: SyncQuota;
            at: number;
        }>(),
        /**
         * FR-010 (changed 2026-12-04), FR-019: the user is in the middle of something here — the inbox is
         * stored for the other tabs and the device copy is applied up to `cursor`; this tab shows it later.
         */
        'Inbox Stored': props<{ cursor: number }>(),
        /** FR-010: the inbox reached the stores; the device copy is applied up to `cursor`. */
        'Inbox Applied': props<{ cursor: number }>(),
        'Pull Failed': props<{ error: SyncError; retryAt: number | null }>(),
        /** FR-015, FR-020: the browser went offline or came back. */
        'Connectivity Changed': props<{ online: boolean }>(),
        /** FR-018, FR-021, FR-024: the account's copy, outbox and meta left this device. */
        'Device Copy Removed': props<{ reason: DeviceCopyRemovalReason }>(),
        /**
         * Accounts FR-016 (deleted here by email): the outbox and meta left this device, the copy
         * stays as data without an account.
         */
        'Owner Released': emptyProps(),
        /** FR-018: the user chose to drop the other account's copy and continue. */
        'Other Account Confirmed': emptyProps(),
        'Other Account Cancelled': emptyProps(),
        /**
         * Push what waits, then pull — now: the back-off wait is over (FR-016), the user chose to wait
         * for their changes before signing out (FR-022), or the owner signed in again (FR-017).
         */
        'Sync Requested': emptyProps(),
        /**
         * FR-017 (changed 2026-12-04): the owner's session ended — its copy is hidden on this device and
         * `outbox` of its changes wait for it; the device goes on without an account. Sign in again.
         */
        'Copy Hidden': props<{ outbox: OutboxCount }>(),
        /** FR-017: the owner signed in again — its copy (`meta`) is shown again and what waits is sent. */
        'Copy Restored': props<{ meta: SyncMeta; outbox: OutboxCount }>(),
        /**
         * FR-015, FR-020: the browser refused a write of the device copy, the outbox or the meta — what
         * it holds lives in memory until the page closes, and the state says so.
         */
        'Storage Refused': emptyProps(),
        /** FR-019, FR-020: the leader tab wrote the meta; this tab follows. `null`: another tab removed it. */
        'Meta Changed Elsewhere': props<{ meta: SyncMeta | null }>(),
    },
});
