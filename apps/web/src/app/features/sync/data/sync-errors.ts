import { AppError } from '../../../core/error/app-error';

import { SyncError, SyncFailure } from './sync.models';

/** The API's stable codes (sync plan «Error codes», auth/accounts) and what they mean for sync. */
const BY_API_CODE: Readonly<Record<string, SyncError>> = {
    // FR-017: the device keeps its copy and its changes; the user signs in again.
    'auth.session-expired': failed('session-expired'),
    'auth.not-signed-in': failed('session-expired'),
    // FR-024: the session interceptor reports it; the session state then removes the copy.
    'auth.account-deleted': failed('session-expired'),
    // FR-026
    'sync.client-outdated': failed('reload-required'),
    'sync.server-outdated': failed('unavailable'),
    'sync.cursor-ahead': { kind: 'cursor-ahead' },
    // Security review of the API half, 2026-12-04: too many pushes this minute — wait (at least `Retry-After`) and retry.
    'sync.too-many-pushes': failed('unavailable'),
    'validation.failed': failed('rejected'),
    'sync.polygon-image-changed': failed('rejected'),
    'http.payload-too-large': failed('rejected'),
};

function failed(reason: SyncFailure): SyncError {
    return { kind: 'failed', reason };
}

/**
 * Maps an `AppError` of a sync request (already mapped by
 * `core/http/error.interceptor.ts`) to what sync does next (plan «State»,
 * «Error codes»). An unknown failure is retried rather than stopping sync
 * for good: retrying is harmless (ADR-0009, receipts).
 */
export function toSyncFailure(error: AppError): SyncError {
    const known = error.apiCode === undefined ? undefined : BY_API_CODE[error.apiCode];
    if (known) return known;
    switch (error.code) {
        case 'network.offline':
            return { kind: 'offline' };
        case 'response.invalid':
            return failed('unreadable');
        case 'request.rejected':
            return failed('rejected');
        case 'network.unavailable':
        case 'unknown':
            return failed('unavailable');
    }
}

/** FR-016: what is retried with the back-off, without the user. */
export function isRetryable(error: SyncError): boolean {
    return error.kind === 'offline' || (error.kind === 'failed' && error.reason === 'unavailable');
}
