import { MatDialog } from '@angular/material/dialog';
import { Observable } from 'rxjs';

import { openConfirm } from '../../../shared';
import { SYNC_DIALOGS } from '../data/sync-messages';

/**
 * FR-022: changes are waiting at sign-out. `true` signs out anyway; the
 * default — the focused button, Escape, the backdrop — waits for them.
 */
export function confirmSignOut(dialog: MatDialog, pending: number): Observable<boolean> {
    return openConfirm(dialog, SYNC_DIALOGS.signOut(pending));
}

/**
 * FR-018: another account signed in over this device's copy. `true` drops
 * that copy and continues; the default cancels, signing the new session out.
 */
export function confirmOtherAccount(dialog: MatDialog, pending: number): Observable<boolean> {
    return openConfirm(dialog, SYNC_DIALOGS.otherAccount(pending));
}
