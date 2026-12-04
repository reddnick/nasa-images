import { SyncFailure } from './sync.models';

/** "1 change", "3 changes". */
export function changesCount(count: number): string {
    return count === 1 ? '1 change' : `${count} changes`;
}

/**
 * Every word the sync state shows (FR-020), in one place. Text only — the
 * state never relies on colour (plan «UI states»). A failure says whether
 * the user has to act, and how.
 */
export const SYNC_MESSAGES = {
    off: 'Sync is off',
    sending: 'Sending…',
    upToDate: 'Up to date',
    waitingOffline: 'Waiting — offline',
    waitingQuota: 'Waiting — over the quota',
    combiningDetail: 'Adding what this device holds to your account.',
    offlineDetail: (pending: number): string =>
        pending > 0
            ? `${changesCount(pending)} will be sent when the connection returns.`
            : 'Changes will be sent when the connection returns.',
    quotaDetail: (held: number): string =>
        `${changesCount(held)} wait on this device: your account holds as many annotated images as it can. They are sent once it holds fewer.`,
    signInAgain: 'Sign in again',
    reload: 'Reload',
    failures: {
        'session-expired': {
            label: 'Sync paused — sign in again',
            detail: 'Your session ended. Your changes are kept on this device and sent after you sign in again.',
        },
        'reload-required': {
            label: 'Sync stopped — reload the page',
            detail: 'Your account was updated by a newer version of the app. Reload this page to keep syncing.',
        },
        unreadable: {
            label: 'Sync stopped — reload the page',
            detail: 'Your account holds data this version of the app cannot read. Nothing on this device was changed. Reload this page to keep syncing.',
        },
        rejected: {
            label: 'Sync stopped — reload the page',
            detail: 'Your account refused some changes. Reload this page to try again.',
        },
        unavailable: {
            label: 'Sync failed — retrying',
            detail: 'Your account cannot be reached right now. Changes are kept on this device and sent automatically.',
        },
    } satisfies Readonly<Record<SyncFailure, { readonly label: string; readonly detail: string }>>,
} as const;
