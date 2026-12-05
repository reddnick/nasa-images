import { AppErrorCode, createAppError } from '../../../core/error/app-error';

import { isRetryable, toSyncFailure } from './sync-errors';

function apiError(code: AppErrorCode, status: number, apiCode: string): ReturnType<typeof createAppError> {
    return createAppError(code, { status, api: { apiCode, fieldIssues: [] } });
}

describe('toSyncFailure', () => {
    it('FR-015: no answer at all is "offline" — the changes wait for the connection', () => {
        expect(toSyncFailure(createAppError('network.offline', { status: 0 }))).toEqual({ kind: 'offline' });
    });

    it('FR-016: a server that is down, busy or too slow is "unavailable" and retried', () => {
        expect(toSyncFailure(createAppError('network.unavailable', { status: 503 }))).toEqual({
            kind: 'failed',
            reason: 'unavailable',
        });
        expect(toSyncFailure(createAppError('network.unavailable'))).toEqual({ kind: 'failed', reason: 'unavailable' });
    });

    it('security review of the API half, 2026-12-04: the account refusing pushes for a while is a wait, not something to act on', () => {
        const limited = apiError('network.unavailable', 429, 'sync.too-many-pushes');
        expect(toSyncFailure(limited)).toEqual({ kind: 'failed', reason: 'unavailable' });
        expect(isRetryable(toSyncFailure(limited))).toBe(true);
    });

    it('FR-017: an expired or missing session asks the user to sign in again and keeps the changes', () => {
        for (const apiCode of ['auth.session-expired', 'auth.not-signed-in']) {
            expect(toSyncFailure(apiError('request.rejected', 401, apiCode))).toEqual({
                kind: 'failed',
                reason: 'session-expired',
            });
        }
    });

    it('FR-024: a deleted account stops sync like an ended session; the session state then removes the copy', () => {
        expect(toSyncFailure(apiError('request.rejected', 401, 'auth.account-deleted'))).toEqual({
            kind: 'failed',
            reason: 'session-expired',
        });
    });

    it('FR-026: the server refusing this version asks for a reload', () => {
        expect(toSyncFailure(apiError('request.rejected', 409, 'sync.client-outdated'))).toEqual({
            kind: 'failed',
            reason: 'reload-required',
        });
    });

    it('FR-026: a server older than this app (a rollout in progress) is retried later', () => {
        expect(toSyncFailure(apiError('request.rejected', 409, 'sync.server-outdated'))).toEqual({
            kind: 'failed',
            reason: 'unavailable',
        });
    });

    it('FR-009: a cursor the account has not reached means "pull everything again"', () => {
        expect(toSyncFailure(apiError('request.rejected', 409, 'sync.cursor-ahead'))).toEqual({
            kind: 'cursor-ahead',
        });
    });

    it('FR-026: a refused batch (422, 413) stops sync and asks for a reload', () => {
        for (const [status, apiCode] of [
            [422, 'validation.failed'],
            [422, 'sync.polygon-image-changed'],
            [413, 'http.payload-too-large'],
        ] as const) {
            expect(toSyncFailure(apiError('request.rejected', status, apiCode))).toEqual({
                kind: 'failed',
                reason: 'rejected',
            });
        }
    });

    it('FR-026: any other refusal of the request is "rejected"', () => {
        expect(toSyncFailure(createAppError('request.rejected', { status: 404 }))).toEqual({
            kind: 'failed',
            reason: 'rejected',
        });
    });

    it('FR-026, Edge Cases: an answer this version cannot read stops sync — the device copy is never touched', () => {
        expect(toSyncFailure(createAppError('response.invalid'))).toEqual({ kind: 'failed', reason: 'unreadable' });
    });

    it('anything unexpected is retried rather than stopping sync for good', () => {
        expect(toSyncFailure(createAppError('unknown'))).toEqual({ kind: 'failed', reason: 'unavailable' });
    });
});

describe('isRetryable', () => {
    it('FR-016: offline and unavailable are retried without the user; every other failure waits for the user', () => {
        expect(isRetryable({ kind: 'offline' })).toBe(true);
        expect(isRetryable({ kind: 'failed', reason: 'unavailable' })).toBe(true);
        expect(isRetryable({ kind: 'cursor-ahead' })).toBe(false);
        for (const reason of ['session-expired', 'reload-required', 'unreadable', 'rejected'] as const) {
            expect(isRetryable({ kind: 'failed', reason })).toBe(false);
        }
    });
});
