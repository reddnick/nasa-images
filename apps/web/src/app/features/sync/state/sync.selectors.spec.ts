import { SyncPhase } from '../data/sync.models';

import { initialSyncState, SYNC_FEATURE_KEY, SyncState } from './sync.reducer';
import {
    selectInboxWaiting,
    selectIsIndicatorShown,
    selectPendingChanges,
    selectSyncView,
    selectUserBusy,
    SyncView,
} from './sync.selectors';

const T0 = 1_764_850_000_000;

function view(phase: SyncPhase, counts: { pending?: number; held?: number } = {}): SyncView {
    return selectSyncView.projector(phase, counts.pending ?? 0, counts.held ?? 0, T0);
}

describe('sync selectors', () => {
    describe('selectSyncView (FR-020, SC-008)', () => {
        it('off: nothing to render', () => {
            expect(view({ status: 'off' })).toMatchObject({ status: 'off', isVisible: false, action: null });
        });

        it('FR-020: up to date, with the time of the last success', () => {
            expect(view({ status: 'up-to-date' })).toEqual({
                status: 'up-to-date',
                isVisible: true,
                isBusy: false,
                label: 'Up to date',
                detail: null,
                action: null,
                actionLabel: null,
                pending: 0,
                lastSuccessAt: T0,
            });
        });

        it('FR-020: sending and combining show progress', () => {
            for (const phase of [{ status: 'sending' }, { status: 'combining' }] as const) {
                expect(view(phase)).toMatchObject({ isVisible: true, isBusy: true, label: 'Sending…', action: null });
            }
            expect(view({ status: 'combining' }).detail).toMatch(/adding what this device holds/i);
        });

        it('FR-015, FR-020: waiting — offline, with how many changes wait', () => {
            expect(view({ status: 'waiting', reason: 'offline' }, { pending: 3 })).toMatchObject({
                isBusy: false,
                label: 'Waiting — offline',
                detail: '3 changes will be sent when the connection returns.',
                pending: 3,
                action: null,
            });
            expect(view({ status: 'waiting', reason: 'offline' }, { pending: 1 }).detail).toMatch(/^1 change will/);
        });

        it('FR-027: waiting — over the quota, with how many changes are held', () => {
            expect(view({ status: 'waiting', reason: 'quota' }, { pending: 2, held: 2 })).toMatchObject({
                label: 'Waiting — over the quota',
                detail: expect.stringMatching(/^2 changes wait on this device/),
                action: null,
            });
        });

        it('FR-017: an ended session asks the user to sign in again', () => {
            expect(view({ status: 'failed', reason: 'session-expired', retryAt: null })).toMatchObject({
                label: 'Sync paused — sign in again',
                action: 'sign-in',
                actionLabel: 'Sign in again',
                isBusy: false,
            });
        });

        it('FR-026: a newer version, unreadable data or a refused batch ask the user to reload', () => {
            for (const reason of ['reload-required', 'unreadable', 'rejected'] as const) {
                expect(view({ status: 'failed', reason, retryAt: null })).toMatchObject({
                    label: 'Sync stopped — reload the page',
                    action: 'reload',
                    actionLabel: 'Reload',
                });
            }
            expect(view({ status: 'failed', reason: 'unreadable', retryAt: null }).detail).toMatch(
                /nothing on this device was changed/i,
            );
        });

        it('FR-016, FR-020: an unreachable account needs no action — it is retried — and keeps the last success time', () => {
            expect(view({ status: 'failed', reason: 'unavailable', retryAt: T0 + 5000 })).toMatchObject({
                label: 'Sync failed — retrying',
                action: null,
                actionLabel: null,
                lastSuccessAt: T0,
            });
        });

        it('reads the phase, counts and last success from the sync state', () => {
            const state: SyncState = {
                ...initialSyncState,
                owner: 'acc-1',
                pending: 4,
                held: 0,
                lastSuccessAt: T0,
                phase: { status: 'waiting', reason: 'offline' },
            };
            expect(selectSyncView({ [SYNC_FEATURE_KEY]: state })).toMatchObject({
                status: 'waiting',
                pending: 4,
                lastSuccessAt: T0,
            });
        });
    });

    it('FR-022: the changes a sign-out would lose — held ones included', () => {
        const state: SyncState = { ...initialSyncState, pending: 5, held: 2 };
        expect(selectPendingChanges({ [SYNC_FEATURE_KEY]: state })).toBe(5);
    });

    describe('selectUserBusy (FR-010)', () => {
        interface Root {
            readonly gesture: boolean;
            readonly panel: boolean;
        }
        const busy = selectUserBusy(
            (root: Root) => root.gesture,
            (root: Root) => root.panel,
        );

        it('FR-010: busy while a gesture is in progress or the suggestions are open; idle when neither', () => {
            expect(busy({ gesture: false, panel: false })).toBe(false);
            expect(busy({ gesture: true, panel: false })).toBe(true);
            expect(busy({ gesture: false, panel: true })).toBe(true);
            expect(busy({ gesture: true, panel: true })).toBe(true);
        });
    });

    describe('PWA seams', () => {
        it('PWA FR-019: the indicator is shown whenever sync shows a state — then it is the only offline indicator', () => {
            expect(selectIsIndicatorShown({})).toBe(false);
            expect(selectIsIndicatorShown({ [SYNC_FEATURE_KEY]: initialSyncState })).toBe(false);
            const waiting: SyncState = { ...initialSyncState, phase: { status: 'waiting', reason: 'offline' } };
            expect(selectIsIndicatorShown({ [SYNC_FEATURE_KEY]: waiting })).toBe(true);
        });

        it('PWA FR-015: records from the account held until the user is idle keep an update waiting', () => {
            expect(selectInboxWaiting({})).toBe(false);
            expect(selectInboxWaiting({ [SYNC_FEATURE_KEY]: initialSyncState })).toBe(false);
            const held: SyncState = { ...initialSyncState, inbox: [{} as never] };
            expect(selectInboxWaiting({ [SYNC_FEATURE_KEY]: held })).toBe(true);
        });
    });
});
