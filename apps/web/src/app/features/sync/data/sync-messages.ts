import { SyncFailure } from './sync.models';

/** "1 change", "3 changes". */
export function changesCount(count: number): string {
    return count === 1 ? '1 change' : `${count} changes`;
}

function counted(count: number, one: string, many: string): string {
    return `${count} ${count === 1 ? one : many}`;
}

/** FR-007, «Open questions» 2: the images that kept only their most recently changed polygons, by title. */
function keptOn(titles: readonly string[], maxPolygons: number): string {
    return `Kept the ${maxPolygons} most recently changed polygons on: ${titles.join(', ')}.`;
}

/**
 * One notice per event (plan «Effects» notify): what a first sign-in added (FR-007), polygons trimmed by
 * concurrent adds («Open questions» 2), an image over the quota (FR-027), an account that is gone (FR-024),
 * changes the account refused (FR-015, changed 2026-12-05).
 */
export const SYNC_NOTICES = {
    combined: (phrases: number, images: number, trimmed: readonly string[], maxPolygons: number): string => {
        const added = `Added ${counted(phrases, 'phrase', 'phrases')} and ${counted(images, 'image', 'images')} to your account.`;
        return trimmed.length > 0 ? `${added} ${keptOn(trimmed, maxPolygons)}` : added;
    },
    trimmed: (titles: readonly string[], maxPolygons: number): string => keptOn(titles, maxPolygons),
    overQuota: (limit: number): string =>
        `An image did not fit in your account (${limit} images); its polygons wait on this device.`,
    accountGone: 'This account no longer exists; its data was removed from this device.',
    // FR-015 (changed 2026-12-05): the account refused changes (FR-026); they left the queue, the data stays here.
    refused: (count: number): string =>
        `Your account refused ${changesCount(count)}; ${count === 1 ? 'it stays' : 'they stay'} only on this device.`,
} as const;

/** The two questions sync asks (FR-018, FR-022); the choice that keeps data is the default. */
export const SYNC_DIALOGS = {
    signOut: (pending: number) => ({
        title: 'Changes not sent yet',
        message: `${changesCount(pending)} ${pending === 1 ? 'has' : 'have'} not reached your account yet. Signing out now loses them.`,
        cancelLabel: 'Wait for them',
        confirmLabel: 'Sign out anyway',
    }),
    otherAccount: (pending: number) => ({
        title: "Another account's data",
        message:
            pending > 0
                ? `This device holds another account's data; its ${changesCount(pending)} not sent yet will be lost.`
                : "This device holds another account's data. It will be removed from this device.",
        cancelLabel: 'Cancel',
        confirmLabel: 'Continue',
    }),
} as const;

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
            detail: "Your session ended. This account's history and polygons are kept on this device, hidden, and come back with your waiting changes when you sign in again.",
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
        'storage-full': {
            label: 'Sync stopped — browser storage is full',
            detail: 'This browser could not save everything sync needs. What it could not save is kept only until this page is closed; changes still reach your account while you are online. Free some space in this browser, then sign in again.',
        },
    } satisfies Readonly<Record<SyncFailure, { readonly label: string; readonly detail: string }>>,
} as const;
