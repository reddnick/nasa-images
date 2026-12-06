import { Action } from '@ngrx/store';

import { accountActions, Account } from '../../account';
import { SyncMeta } from '../data/sync.models';
import { SyncRecord } from '../data/sync.schemas';

import { syncActions } from './sync.actions';
import { initialSyncState, syncReducer, SyncState } from './sync.reducer';

const ACCOUNT: Account = {
    id: 'acc-1',
    email: 'ann@example.com',
    createdAt: '2026-12-01T00:00:00.000Z',
    lastSignInAt: '2026-12-04T00:00:00.000Z',
};
const T0 = 1_764_850_000_000;
const QUOTA = { annotatedImages: 3, limit: 500 };
const ID_A = '0b6d8f3e-6c1a-4f2b-9a1e-3c5d7e9f1a2b';
const ID_B = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const ID_C = '1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d';

const MOON: SyncRecord = { seq: 41, kind: 'phrase', key: 'moon', removed: true };
const MARS: SyncRecord = { seq: 42, kind: 'phrase', key: 'mars', removed: true };

const META: SyncMeta = {
    version: 1,
    owner: 'acc-1',
    cursor: 40,
    phase: 'ready',
    status: { status: 'up-to-date' },
    lastSuccessAt: T0,
    quotaNoticeShown: false,
};

const reduce = (state: SyncState, ...actions: Action[]): SyncState =>
    actions.reduce((current, action) => syncReducer(current, action), state);

/** A signed-in device, synced and idle. */
const SYNCED = reduce(initialSyncState, syncActions.started({ meta: META, outbox: { pending: 0, held: 0 } }));

describe('syncReducer', () => {
    it('FR-001: starts off — no owner, nothing waiting, nothing applied', () => {
        expect(initialSyncState).toEqual({
            owner: null,
            sessionAccountId: null,
            cursor: 0,
            pending: 0,
            held: 0,
            inbox: [],
            inboxCursor: null,
            online: true,
            lastSuccessAt: null,
            phase: { status: 'off' },
        });
    });

    describe('started', () => {
        it('FR-001: without a stored meta sync stays off', () => {
            const state = reduce(
                initialSyncState,
                syncActions.started({ meta: null, outbox: { pending: 0, held: 0 } }),
            );
            expect(state.phase).toEqual({ status: 'off' });
        });

        it('FR-015, FR-019, FR-020: resumes the owner, cursor, counts and the state the leader last wrote', () => {
            const meta: SyncMeta = { ...META, status: { status: 'waiting', reason: 'offline' } };
            const state = reduce(initialSyncState, syncActions.started({ meta, outbox: { pending: 3, held: 1 } }));
            expect(state).toMatchObject({
                owner: 'acc-1',
                cursor: 40,
                pending: 3,
                held: 1,
                lastSuccessAt: T0,
                phase: { status: 'waiting', reason: 'offline' },
            });
        });

        it('QA 2026-12-06 BUG 4 (PWA FR-022): a start offline is "waiting — offline", whatever the leader last wrote', () => {
            const offline = reduce(initialSyncState, syncActions.connectivityChanged({ online: false }));
            const upToDate = reduce(offline, syncActions.started({ meta: META, outbox: { pending: 0, held: 0 } }));
            expect(upToDate.phase).toEqual({ status: 'waiting', reason: 'offline' });
            const failed: SyncMeta = { ...META, status: { status: 'failed', reason: 'unavailable', retryAt: null } };
            const waiting = reduce(offline, syncActions.started({ meta: failed, outbox: { pending: 2, held: 0 } }));
            expect(waiting.phase).toEqual({ status: 'waiting', reason: 'offline' });
            // A failure the user must act on stays (FR-020), offline or not.
            const expired: SyncMeta = {
                ...META,
                status: { status: 'failed', reason: 'session-expired', retryAt: null },
            };
            expect(
                reduce(offline, syncActions.started({ meta: expired, outbox: { pending: 0, held: 0 } })).phase,
            ).toEqual({ status: 'failed', reason: 'session-expired', retryAt: null });
        });

        it('FR-005: a combine a reload interrupted is still combining', () => {
            const meta: SyncMeta = { ...META, owner: null, phase: 'combining', status: { status: 'combining' } };
            expect(
                reduce(initialSyncState, syncActions.started({ meta, outbox: { pending: 0, held: 0 } })).phase,
            ).toEqual({
                status: 'combining',
            });
        });

        it('a meta that says "off" for an owner resumes as sending — the start pushes and pulls at once', () => {
            const meta: SyncMeta = { ...META, status: { status: 'off' } };
            expect(
                reduce(initialSyncState, syncActions.started({ meta, outbox: { pending: 0, held: 0 } })).phase,
            ).toEqual({
                status: 'sending',
            });
        });
    });

    it('FR-018, FR-021: remembers which account was signed in on this page, from the account events', () => {
        for (const action of [
            accountActions.sessionConfirmed({ account: ACCOUNT }),
            accountActions.signInSucceeded({ account: ACCOUNT, returnUrl: null }),
            accountActions.signUpSucceeded({ account: ACCOUNT, returnUrl: null }),
        ]) {
            expect(reduce(initialSyncState, action).sessionAccountId).toBe('acc-1');
        }
    });

    describe('adopting and combining', () => {
        it('FR-002, FR-003: an empty device adopts the account — owner set, cursor 0, the full pull is sending', () => {
            const state = reduce(initialSyncState, syncActions.ownerAdopted({ accountId: 'acc-1' }));
            expect(state).toMatchObject({
                owner: 'acc-1',
                sessionAccountId: 'acc-1',
                cursor: 0,
                phase: { status: 'sending' },
            });
        });

        it('FR-015: adopting while offline waits for the connection', () => {
            const offline = reduce(initialSyncState, syncActions.connectivityChanged({ online: false }));
            expect(reduce(offline, syncActions.ownerAdopted({ accountId: 'acc-1' })).phase).toEqual({
                status: 'waiting',
                reason: 'offline',
            });
        });

        it('FR-005, FR-020: a combine shows as combining, then the combined copy is owned and being sent', () => {
            const combining = reduce(initialSyncState, syncActions.combineStarted());
            expect(combining.phase).toEqual({ status: 'combining' });
            const done = reduce(
                combining,
                syncActions.combineFinished({
                    summary: { phrasesAdded: 2, imagesAdded: 1, trimmed: [] },
                    owner: 'acc-1',
                    cursor: 12,
                    outbox: { pending: 5, held: 0 },
                }),
            );
            expect(done).toMatchObject({
                owner: 'acc-1',
                cursor: 12,
                pending: 5,
                held: 0,
                phase: { status: 'sending' },
            });
        });

        it('Edge Cases (large first sync): a failed combine says why and leaves the copy without an owner', () => {
            const failed = reduce(
                initialSyncState,
                syncActions.combineStarted(),
                syncActions.combineFailed({ error: { kind: 'failed', reason: 'unavailable' } }),
            );
            expect(failed).toMatchObject({
                owner: null,
                phase: { status: 'failed', reason: 'unavailable', retryAt: null },
            });
        });
    });

    describe('the outbox', () => {
        it('FR-008, FR-020: a queued change shows as being sent', () => {
            const state = reduce(SYNCED, syncActions.changesQueued({ outbox: { pending: 2, held: 0 } }));
            expect(state).toMatchObject({ pending: 2, held: 0, phase: { status: 'sending' } });
        });

        it('FR-027: when only held changes wait, the state is "waiting — over the quota"', () => {
            const state = reduce(SYNCED, syncActions.changesQueued({ outbox: { pending: 2, held: 2 } }));
            expect(state.phase).toEqual({ status: 'waiting', reason: 'quota' });
        });

        it('FR-027: once the held changes are released and gone, the state is up to date again', () => {
            const state = reduce(
                SYNCED,
                syncActions.outboxChanged({ outbox: { pending: 1, held: 1 } }),
                syncActions.outboxChanged({ outbox: { pending: 0, held: 0 } }),
            );
            expect(state.phase).toEqual({ status: 'up-to-date' });
        });

        it('FR-017, FR-020: a failure the user must act on stays shown while the counts move', () => {
            const expired = reduce(
                SYNCED,
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'session-expired' }, retryAt: null }),
                syncActions.changesQueued({ outbox: { pending: 4, held: 0 } }),
            );
            expect(expired).toMatchObject({ pending: 4, phase: { status: 'failed', reason: 'session-expired' } });
        });
    });

    describe('push', () => {
        it('FR-020: a push shows as sending', () => {
            expect(reduce(SYNCED, syncActions.pushStarted()).phase).toEqual({ status: 'sending' });
        });

        it('FR-001: without an owner nothing is ever shown as sending', () => {
            expect(reduce(initialSyncState, syncActions.pushStarted(), syncActions.pullStarted()).phase).toEqual({
                status: 'off',
            });
        });

        it('FR-008, FR-011: the answered records wait in the inbox; a refused change has none; a pull follows', () => {
            const state = reduce(
                SYNCED,
                syncActions.pushStarted(),
                syncActions.pushSucceeded({
                    results: [
                        { id: ID_A, outcome: 'applied', record: MOON },
                        { id: ID_B, outcome: 'superseded', record: MARS },
                        { id: ID_C, outcome: 'over-quota' },
                    ],
                    trimmed: [],
                    quota: QUOTA,
                    at: T0 + 10,
                    outbox: { pending: 1, held: 1 },
                }),
            );
            expect(state).toMatchObject({
                inbox: [MOON, MARS],
                pending: 1,
                held: 1,
                lastSuccessAt: T0 + 10,
                phase: { status: 'sending' },
            });
            expect(state.cursor).toBe(40);
        });

        it('FR-008: a clear is answered without a record; its tombstones come with the pull, so the inbox gets nothing', () => {
            const state = reduce(
                SYNCED,
                syncActions.pushStarted(),
                syncActions.pushSucceeded({
                    results: [
                        { id: ID_A, outcome: 'applied' },
                        { id: ID_B, outcome: 'superseded', record: MARS },
                    ],
                    trimmed: [],
                    quota: QUOTA,
                    at: T0 + 10,
                    outbox: { pending: 0, held: 0 },
                }),
            );
            expect(state.inbox).toEqual([MARS]);
        });

        it('QA 2026-12-05 re-test 2 BUG 2, FR-015: changes the account refused leave the counts; the push goes on, so it is sending', () => {
            const state = reduce(
                SYNCED,
                syncActions.changesQueued({ outbox: { pending: 2, held: 0 } }),
                syncActions.pushStarted(),
                syncActions.changesRefused({ count: 1, outbox: { pending: 1, held: 0 } }),
            );
            expect(state).toMatchObject({ pending: 1, held: 0, lastSuccessAt: T0, phase: { status: 'sending' } });
        });

        it('FR-015: a push that reached nothing waits for the connection', () => {
            const state = reduce(SYNCED, syncActions.pushFailed({ error: { kind: 'offline' }, retryAt: T0 + 5000 }));
            expect(state.phase).toEqual({ status: 'waiting', reason: 'offline' });
        });

        it('FR-016, FR-020: an unavailable account is a failure with the time of the next retry', () => {
            const state = reduce(
                SYNCED,
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: T0 + 5000 }),
            );
            expect(state.phase).toEqual({ status: 'failed', reason: 'unavailable', retryAt: T0 + 5000 });
            expect(state.lastSuccessAt).toBe(T0);
        });
    });

    describe('pull', () => {
        it('FR-009: pages wait in the inbox with their cursor; while more come, it is sending', () => {
            const state = reduce(
                SYNCED,
                syncActions.pullStarted(),
                syncActions.pageReceived({ records: [MOON], cursor: 41, hasMore: true, quota: QUOTA, at: T0 }),
            );
            expect(state).toMatchObject({ inbox: [MOON], inboxCursor: 41, cursor: 40, phase: { status: 'sending' } });
        });

        it('FR-009, FR-020: the last page settles the state — up to date, and the time of this success', () => {
            const state = reduce(
                SYNCED,
                syncActions.pullStarted(),
                syncActions.pageReceived({ records: [MOON], cursor: 41, hasMore: true, quota: QUOTA, at: T0 + 1 }),
                syncActions.pageReceived({ records: [MARS], cursor: 42, hasMore: false, quota: QUOTA, at: T0 + 2 }),
            );
            expect(state).toMatchObject({
                inbox: [MOON, MARS],
                inboxCursor: 42,
                lastSuccessAt: T0 + 2,
                phase: { status: 'up-to-date' },
            });
        });

        it('FR-008: a change queued during the pull keeps the state at sending', () => {
            const state = reduce(
                SYNCED,
                syncActions.pullStarted(),
                syncActions.changesQueued({ outbox: { pending: 1, held: 0 } }),
                syncActions.pageReceived({ records: [], cursor: 40, hasMore: false, quota: QUOTA, at: T0 }),
            );
            expect(state.phase).toEqual({ status: 'sending' });
        });

        it('QA 2026-12-05 BUG 3, FR-020: a pull while a throttled push waits for its retry keeps "retrying" until the push tries again', () => {
            const throttled = { status: 'failed', reason: 'unavailable', retryAt: T0 + 23_000 } as const;
            const waiting = reduce(
                SYNCED,
                syncActions.changesQueued({ outbox: { pending: 1, held: 0 } }),
                syncActions.pushStarted(),
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: T0 + 23_000 }),
                syncActions.pullStarted(),
                syncActions.pageReceived({ records: [MOON], cursor: 41, hasMore: true, quota: QUOTA, at: T0 + 1 }),
            );
            expect(waiting.phase).toEqual(throttled);
            const pulled = reduce(
                waiting,
                syncActions.pageReceived({ records: [], cursor: 41, hasMore: false, quota: QUOTA, at: T0 + 2 }),
            );
            expect(pulled).toMatchObject({ phase: throttled, lastSuccessAt: T0 + 2 });
            expect(reduce(pulled, syncActions.pushStarted()).phase).toEqual({ status: 'sending' });
        });

        it('QA 2026-12-05 re-test 2 BUG 2, FR-020: after a push stopped until the user acts, a pull keeps that failure — never "Sending…" with nothing sent', () => {
            const stopped = { status: 'failed', reason: 'rejected', retryAt: null } as const;
            const failed = reduce(
                SYNCED,
                syncActions.changesQueued({ outbox: { pending: 1, held: 0 } }),
                syncActions.pushStarted(),
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'rejected' }, retryAt: null }),
                syncActions.pullStarted(),
            );
            expect(failed.phase).toEqual(stopped);
            const pulled = reduce(
                failed,
                syncActions.pageReceived({ records: [], cursor: 40, hasMore: false, quota: QUOTA, at: T0 + 2 }),
            );
            expect(pulled).toMatchObject({ phase: stopped, lastSuccessAt: T0 + 2 });
        });

        it('QA 2026-12-05 re-test 2 BUG 2, FR-020: reloaded with a stopped push stored, the pull at start keeps saying so', () => {
            const stopped = { status: 'failed', reason: 'rejected', retryAt: null } as const;
            const reloaded = reduce(
                initialSyncState,
                syncActions.started({ meta: { ...META, status: stopped }, outbox: { pending: 1, held: 0 } }),
                syncActions.pullStarted(),
                syncActions.pageReceived({ records: [], cursor: 40, hasMore: false, quota: QUOTA, at: T0 + 2 }),
            );
            expect(reloaded.phase).toEqual(stopped);
        });

        it('review 2026-12-05, FR-020: a pull sent back to 0 (cursor ahead) after a push stopped keeps the push\'s failure, not "Sending…"', () => {
            const stopped = { status: 'failed', reason: 'rejected', retryAt: null } as const;
            const state = reduce(
                SYNCED,
                syncActions.changesQueued({ outbox: { pending: 1, held: 0 } }),
                syncActions.pushStarted(),
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'rejected' }, retryAt: null }),
                syncActions.pullFailed({ error: { kind: 'cursor-ahead' }, retryAt: null }),
            );
            expect(state).toMatchObject({ cursor: 0, inbox: [], inboxCursor: null, phase: stopped });
        });

        it('FR-010: applying the inbox moves the cursor and empties it', () => {
            const state = reduce(
                SYNCED,
                syncActions.pageReceived({ records: [MOON], cursor: 41, hasMore: false, quota: QUOTA, at: T0 }),
                syncActions.inboxApplied({ cursor: 41 }),
            );
            expect(state).toMatchObject({ cursor: 41, inbox: [], inboxCursor: null });
        });

        it('FR-009: an account behind this cursor (restored backup) is pulled again from 0, nothing half-applied', () => {
            const state = reduce(
                SYNCED,
                syncActions.pageReceived({ records: [MOON], cursor: 41, hasMore: true, quota: QUOTA, at: T0 }),
                syncActions.pullFailed({ error: { kind: 'cursor-ahead' }, retryAt: null }),
            );
            expect(state).toMatchObject({ cursor: 0, inbox: [], inboxCursor: null, phase: { status: 'sending' } });
        });

        it('FR-026: an unreadable page stops sync with a reason, and the cursor stays', () => {
            const state = reduce(
                SYNCED,
                syncActions.pullFailed({ error: { kind: 'failed', reason: 'unreadable' }, retryAt: null }),
            );
            expect(state).toMatchObject({
                cursor: 40,
                phase: { status: 'failed', reason: 'unreadable', retryAt: null },
            });
        });
    });

    describe('connectivity', () => {
        it('SC-008: going offline shows "waiting — offline"; coming back shows sending, as the push and pull start', () => {
            const offline = reduce(SYNCED, syncActions.connectivityChanged({ online: false }));
            expect(offline).toMatchObject({ online: false, phase: { status: 'waiting', reason: 'offline' } });
            const back = reduce(offline, syncActions.connectivityChanged({ online: true }));
            expect(back).toMatchObject({ online: true, phase: { status: 'sending' } });
        });

        it('FR-020: a failure that needs the user is not hidden by going offline', () => {
            const state = reduce(
                SYNCED,
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'reload-required' }, retryAt: null }),
                syncActions.connectivityChanged({ online: false }),
            );
            expect(state.phase).toEqual({ status: 'failed', reason: 'reload-required', retryAt: null });
        });

        it('FR-016: an unavailable account while the device goes offline is "waiting — offline"', () => {
            const state = reduce(
                SYNCED,
                syncActions.pushFailed({ error: { kind: 'failed', reason: 'unavailable' }, retryAt: T0 }),
                syncActions.connectivityChanged({ online: false }),
            );
            expect(state.phase).toEqual({ status: 'waiting', reason: 'offline' });
        });

        it('FR-001: without an owner going offline changes nothing that is shown', () => {
            expect(reduce(initialSyncState, syncActions.connectivityChanged({ online: false })).phase).toEqual({
                status: 'off',
            });
        });
    });

    describe('leaving', () => {
        const busy = reduce(
            SYNCED,
            syncActions.changesQueued({ outbox: { pending: 3, held: 1 } }),
            syncActions.pageReceived({ records: [MOON], cursor: 41, hasMore: true, quota: QUOTA, at: T0 }),
        );

        it('FR-018, FR-021, FR-024, SC-010: when the copy leaves, sync is off with nothing left', () => {
            for (const reason of ['signed-out', 'account-deleted', 'other-account'] as const) {
                expect(reduce(busy, syncActions.deviceCopyRemoved({ reason }))).toMatchObject({
                    owner: null,
                    cursor: 0,
                    pending: 0,
                    held: 0,
                    inbox: [],
                    inboxCursor: null,
                    lastSuccessAt: null,
                    phase: { status: 'off' },
                });
            }
        });

        it('accounts FR-016: deleted here by email, the copy stays without an owner and sync is off', () => {
            expect(reduce(busy, syncActions.ownerReleased())).toMatchObject({
                owner: null,
                pending: 0,
                inbox: [],
                phase: { status: 'off' },
            });
        });

        it('FR-018: the other-account answers change nothing by themselves — their effects do', () => {
            expect(reduce(busy, syncActions.otherAccountConfirmed(), syncActions.otherAccountCancelled())).toBe(busy);
        });
    });

    describe('another tab', () => {
        it('FR-019, FR-020: follows the meta the leader wrote — owner, cursor, state and last success', () => {
            const meta: SyncMeta = {
                ...META,
                cursor: 50,
                status: { status: 'failed', reason: 'unavailable', retryAt: T0 + 9 },
                lastSuccessAt: T0 + 5,
            };
            expect(reduce(SYNCED, syncActions.metaChangedElsewhere({ meta }))).toMatchObject({
                owner: 'acc-1',
                cursor: 50,
                lastSuccessAt: T0 + 5,
                phase: { status: 'failed', reason: 'unavailable', retryAt: T0 + 9 },
            });
        });

        it('FR-005: another tab combining shows here as combining', () => {
            const meta: SyncMeta = { ...META, owner: null, phase: 'combining', status: { status: 'combining' } };
            expect(reduce(initialSyncState, syncActions.metaChangedElsewhere({ meta })).phase).toEqual({
                status: 'combining',
            });
        });

        it('FR-019, FR-021 (web review, 2026-12-04): a meta removed by another tab takes the owner with it', () => {
            const follower = reduce(SYNCED, syncActions.outboxChanged({ outbox: { pending: 2, held: 0 } }));
            expect(reduce(follower, syncActions.metaChangedElsewhere({ meta: null }))).toMatchObject({
                owner: null,
                cursor: 0,
                pending: 0,
                phase: { status: 'off' },
            });
        });
    });

    describe('session (T423)', () => {
        it('FR-017 (changed 2026-12-04): a hidden copy leaves no owner, cursor or inbox; its waiting changes are counted', () => {
            const busy = reduce(
                SYNCED,
                syncActions.pageReceived({ records: [MOON], cursor: 41, hasMore: false, quota: QUOTA, at: T0 + 1 }),
            );
            const hidden = reduce(busy, syncActions.copyHidden({ outbox: { pending: 2, held: 1 } }));
            expect(hidden).toMatchObject({
                owner: null,
                cursor: 0,
                inbox: [],
                inboxCursor: null,
                pending: 2,
                held: 1,
                lastSuccessAt: T0 + 1,
                phase: { status: 'failed', reason: 'session-expired', retryAt: null },
            });
        });

        it("FR-017: the owner back — its copy is the device's again and the waiting changes are about to be sent", () => {
            const hidden = reduce(SYNCED, syncActions.copyHidden({ outbox: { pending: 1, held: 0 } }));
            const restored = reduce(
                hidden,
                syncActions.copyRestored({ meta: { ...META, cursor: 44 }, outbox: { pending: 1, held: 0 } }),
            );
            expect(restored).toMatchObject({ owner: 'acc-1', cursor: 44, pending: 1, phase: { status: 'sending' } });
        });

        it('FR-017: a reload or another tab finds the copy hidden and asks to sign in again', () => {
            const meta: SyncMeta = {
                ...META,
                owner: null,
                cursor: 0,
                hidden: {
                    owner: 'acc-1',
                    cursor: 40,
                    lastSuccessAt: T0,
                    quotaNoticeShown: false,
                    history: null,
                    annotations: null,
                },
            };
            const started = reduce(initialSyncState, syncActions.started({ meta, outbox: { pending: 3, held: 0 } }));
            expect(started).toMatchObject({
                owner: null,
                pending: 3,
                phase: { status: 'failed', reason: 'session-expired' },
            });
            expect(reduce(SYNCED, syncActions.metaChangedElsewhere({ meta }))).toMatchObject({
                owner: null,
                phase: { status: 'failed', reason: 'session-expired' },
            });
        });

        it('FR-020 (web review, 2026-12-04): a refused write shows storage full while sync goes on; only a failure that asks the user replaces it', () => {
            const full = reduce(SYNCED, syncActions.storageRefused());
            const STORAGE_FULL = { status: 'failed', reason: 'storage-full', retryAt: null };
            expect(full.phase).toEqual(STORAGE_FULL);
            const page = syncActions.pageReceived({ records: [], cursor: 41, hasMore: false, quota: QUOTA, at: T0 });
            const unavailable = { kind: 'failed', reason: 'unavailable' } as const;
            const going = reduce(
                full,
                syncActions.pushStarted(),
                syncActions.pullStarted(),
                page,
                syncActions.pushFailed({ error: unavailable, retryAt: T0 + 5 }),
            );
            expect(going.phase).toEqual(STORAGE_FULL);
            const reloadRequired = { kind: 'failed', reason: 'reload-required' } as const;
            expect(reduce(full, syncActions.pushFailed({ error: reloadRequired, retryAt: null })).phase).toEqual({
                status: 'failed',
                reason: 'reload-required',
                retryAt: null,
            });
            expect(reduce(initialSyncState, syncActions.storageRefused())).toEqual(initialSyncState);
        });

        it('FR-017, FR-020 (re-review 2026-12-05): a copy that could not be set aside says storage is full', () => {
            const hidden = reduce(SYNCED, syncActions.copyHidden({ outbox: { pending: 1, held: 0 } }));
            expect(reduce(hidden, syncActions.storageRefused()).phase).toEqual({
                status: 'failed',
                reason: 'storage-full',
                retryAt: null,
            });
        });

        it('Edge Cases (large first sync): a combine the browser cannot hold says so', () => {
            const state = reduce(
                initialSyncState,
                syncActions.combineStarted(),
                syncActions.combineFailed({ error: { kind: 'failed', reason: 'storage-full' } }),
            );
            expect(state.phase).toEqual({ status: 'failed', reason: 'storage-full', retryAt: null });
        });
    });
});
