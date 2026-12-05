import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../../../core/logging/app-logger';

import { SyncStorage } from './sync-storage';
import { OutboxEntry, StagedCombine, SyncMeta, SyncNotice } from './sync.models';

const META_KEY = 'nasa-search.sync.v1';
const OUTBOX = `${META_KEY}.outbox.`;

const ID_A = '0b6d8f3e-6c1a-4f2b-9a1e-3c5d7e9f1a2b';
const ID_B = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';

function entry(id: string, phrase = 'moon landing'): OutboxEntry {
    return {
        accountId: 'acc-1',
        itemKey: `phrase:${phrase}`,
        held: false,
        change: { op: 'phrase.remove', id, madeAt: 1_764_850_000_000, baseCursor: 3, phrase },
    };
}

const META: SyncMeta = {
    version: 1,
    owner: 'acc-1',
    cursor: 41,
    phase: 'ready',
    status: { status: 'failed', reason: 'unavailable', retryAt: 1_764_850_010_000 },
    lastSuccessAt: 1_764_850_000_000,
    quotaNoticeShown: false,
};

const STAGED: StagedCombine = {
    accountId: 'acc-1',
    cursor: 12,
    phrases: [
        {
            phrase: 'moon landing',
            firstUsedAt: 1,
            lastUsedAt: 2,
            useCount: 3,
            openCount: 0,
            lastMatchCount: 10,
        },
    ],
    images: [{ id: 'PIA1', frameWidth: 800, frameHeight: 600, title: 'Gale crater' }],
    polygons: [
        {
            id: 'p1',
            imageId: 'PIA1',
            vertices: [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 0, y: 10 },
            ],
            rotation: 0,
            colorIndex: 0,
            order: 0,
            createdAt: 1,
            changedAt: 2,
        },
    ],
    entries: [entry(ID_A)],
    summary: { phrasesAdded: 1, imagesAdded: 1, trimmed: [] },
};

describe('SyncStorage', () => {
    let warn: ReturnType<typeof vi.fn>;

    afterEach(() => localStorage.clear());

    function configure(view: unknown = window): SyncStorage {
        warn = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: view } },
                { provide: AppLogger, useValue: { warn, error: vi.fn() } },
            ],
        });
        return TestBed.inject(SyncStorage);
    }

    /** A new page of the same profile: a fresh injector over the same localStorage. */
    function reload(): SyncStorage {
        TestBed.resetTestingModule();
        return configure();
    }

    describe('outbox', () => {
        it('FR-015: a queued change survives a reload', () => {
            configure().putEntry(entry(ID_A));
            expect(reload().loadOutbox()).toEqual([entry(ID_A)]);
        });

        it('FR-019: each change is one key of its own, so no tab ever rewrites another tab’s change', () => {
            const storage = configure();
            storage.putEntry(entry(ID_A));
            storage.putEntry(entry(ID_B, 'mars'));
            expect(JSON.parse(localStorage.getItem(`${OUTBOX}${ID_A}`) ?? 'null')).toEqual(entry(ID_A));
            expect(JSON.parse(localStorage.getItem(`${OUTBOX}${ID_B}`) ?? 'null')).toEqual(entry(ID_B, 'mars'));
        });

        it('FR-015: an acknowledged change is removed; the others stay', () => {
            const storage = configure();
            storage.putEntry(entry(ID_A));
            storage.putEntry(entry(ID_B, 'mars'));
            storage.removeEntries([ID_A]);
            expect(storage.loadOutbox()).toEqual([entry(ID_B, 'mars')]);
        });

        it('FR-027: an entry marked held is saved as held', () => {
            const storage = configure();
            storage.putEntry({ ...entry(ID_A), held: true });
            expect(reload().loadOutbox()).toEqual([{ ...entry(ID_A), held: true }]);
        });

        it('FR-021, FR-024: clearing the outbox removes every queued change and nothing else', () => {
            const storage = configure();
            storage.putEntry(entry(ID_A));
            storage.putEntry(entry(ID_B, 'mars'));
            storage.saveMeta(META);
            localStorage.setItem('nasa-search.history.v1', '{}');
            storage.clearOutbox();
            expect(storage.loadOutbox()).toEqual([]);
            expect(storage.loadMeta()).toEqual(META);
            expect(localStorage.getItem('nasa-search.history.v1')).toBe('{}');
        });

        it('FR-026: an unreadable entry is dropped and removed, the readable ones load, and it is logged once', () => {
            const storage = configure();
            storage.putEntry(entry(ID_A));
            localStorage.setItem(`${OUTBOX}broken-1`, 'not json');
            localStorage.setItem(`${OUTBOX}broken-2`, JSON.stringify({ ...entry(ID_B), change: { op: 'nope' } }));

            expect(storage.loadOutbox()).toEqual([entry(ID_A)]);
            expect(localStorage.getItem(`${OUTBOX}broken-1`)).toBeNull();
            expect(localStorage.getItem(`${OUTBOX}broken-2`)).toBeNull();
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn).toHaveBeenCalledWith(expect.any(String), { dropped: 2 });
        });

        it('FR-020 (web review, 2026-12-04): a change or a meta the browser refuses is reported; without any storage nothing is', () => {
            const refusing = {
                getItem: (): null => null,
                setItem: (): void => {
                    throw new Error('QuotaExceededError');
                },
                removeItem: (): void => undefined,
                key: (): null => null,
                length: 0,
            };
            const storage = configure({ localStorage: refusing });
            expect(storage.putEntry(entry(ID_A))).toBe(false);
            expect(storage.saveMeta(META)).toBe(false);
            TestBed.resetTestingModule();
            const inMemory = configure(null);
            expect(inMemory.putEntry(entry(ID_A))).toBe(true);
            expect(inMemory.saveMeta(META)).toBe(true);
        });

        it('FR-015: an empty outbox loads as empty without a word', () => {
            expect(configure().loadOutbox()).toEqual([]);
            expect(warn).not.toHaveBeenCalled();
        });
    });

    describe('meta', () => {
        it('FR-018, FR-020: the owner, cursor and status survive a reload', () => {
            configure().saveMeta(META);
            expect(reload().loadMeta()).toEqual(META);
        });

        it('no meta yet reads as absent, without a word', () => {
            expect(configure().loadMeta()).toBeNull();
            expect(warn).not.toHaveBeenCalled();
        });

        it('FR-026: an unreadable meta reads as absent, is logged, and is left in place for a newer version', () => {
            localStorage.setItem(META_KEY, JSON.stringify({ ...META, version: 2 }));
            expect(configure().loadMeta()).toBeNull();
            expect(warn).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem(META_KEY)).not.toBeNull();

            localStorage.setItem(META_KEY, '{');
            expect(reload().loadMeta()).toBeNull();
        });

        it('FR-021: removing the meta leaves the outbox to its own call', () => {
            const storage = configure();
            storage.saveMeta(META);
            storage.putEntry(entry(ID_A));
            storage.removeMeta();
            expect(storage.loadMeta()).toBeNull();
            expect(storage.loadOutbox()).toEqual([entry(ID_A)]);
        });

        it('FR-019: hears another tab change the meta, not a change of a queued entry', () => {
            const storage = configure();
            const changed = vi.fn();
            const subscription = storage.metaChanges().subscribe(changed);
            window.dispatchEvent(new StorageEvent('storage', { key: META_KEY, storageArea: localStorage }));
            window.dispatchEvent(new StorageEvent('storage', { key: `${OUTBOX}${ID_A}`, storageArea: localStorage }));
            expect(changed).toHaveBeenCalledTimes(1);
            subscription.unsubscribe();
        });
    });

    describe('push notices (owner 2026-12-05: "Yes, to the visible tab")', () => {
        const REFUSED: SyncNotice = { id: ID_A, at: 2, kind: 'refused', count: 1 };
        const TRIMMED: SyncNotice = { id: ID_B, at: 1, kind: 'trimmed', titles: ['Gale crater'] };

        it('FR-015, FR-020: each notice lives under a key of its own, never in the meta; taken in the order made, once', () => {
            const storage = configure();
            storage.saveMeta(META);
            expect(storage.saveNotice(REFUSED)).toBe(true);
            expect(storage.saveNotice(TRIMMED)).toBe(true);
            expect(localStorage.getItem(META_KEY)).toBe(JSON.stringify(META));
            expect(storage.takeNotices()).toEqual([TRIMMED, REFUSED]);
            expect(storage.takeNotices()).toEqual([]);
            expect(Object.keys(localStorage).filter(key => key.startsWith(`${META_KEY}.notice.`))).toEqual([]);
        });

        it("FR-021: removing the meta removes the notices with it — they name the account's images", () => {
            const storage = configure();
            storage.saveMeta(META);
            storage.saveNotice(TRIMMED);
            storage.removeMeta();
            expect(storage.takeNotices()).toEqual([]);
        });

        it('FR-026: an unreadable notice is removed and not said', () => {
            const storage = configure();
            localStorage.setItem(`${META_KEY}.notice.x`, '{"kind":"refused","count":0}');
            storage.saveNotice(REFUSED);
            expect(storage.takeNotices()).toEqual([REFUSED]);
            expect(localStorage.getItem(`${META_KEY}.notice.x`)).toBeNull();
            // Review 2026-12-05: dropped, never silently.
            expect(warn).toHaveBeenCalledWith('Unreadable sync notices were dropped', { dropped: 1 });
        });

        it('FR-019: hears another tab leave a notice', () => {
            const storage = configure();
            const changed = vi.fn();
            const subscription = storage.noticeChanges().subscribe(changed);
            window.dispatchEvent(
                new StorageEvent('storage', { key: `${META_KEY}.outbox.x`, storageArea: localStorage }),
            );
            expect(changed).not.toHaveBeenCalled();
            window.dispatchEvent(
                new StorageEvent('storage', { key: `${META_KEY}.notice.${ID_A}`, storageArea: localStorage }),
            );
            expect(changed).toHaveBeenCalledTimes(1);
            subscription.unsubscribe();
        });
    });

    describe('combine notice (verify 2026-12-05: said twice)', () => {
        const SUMMARY = { phrasesAdded: 1, imagesAdded: 0, trimmed: [{ imageId: 'PIA1', title: 'Gale crater' }] };

        it('FR-007: the notice lives under its own key, so a meta written from a stale read never brings it back', () => {
            const storage = configure();
            storage.saveMeta(META);
            storage.saveCombinedNotice(SUMMARY);
            expect(storage.takeCombinedNotice()).toEqual(SUMMARY);
            storage.saveMeta({ ...META, cursor: 42 });
            expect(storage.takeCombinedNotice()).toBeNull();
            expect(storage.loadMeta()).toEqual({ ...META, cursor: 42 });
        });

        it('FR-021: removing the meta removes the notice with it', () => {
            const storage = configure();
            storage.saveMeta(META);
            storage.saveCombinedNotice(SUMMARY);
            storage.removeMeta();
            expect(storage.takeCombinedNotice()).toBeNull();
        });

        it('FR-026: an unreadable notice reads as none and is removed', () => {
            const storage = configure();
            localStorage.setItem(`${META_KEY}.combined-notice`, '{"phrasesAdded":-1}');
            expect(storage.takeCombinedNotice()).toBeNull();
            expect(localStorage.getItem(`${META_KEY}.combined-notice`)).toBeNull();
            // Review 2026-12-05: dropped, never silently.
            expect(warn).toHaveBeenCalledWith('Unreadable sync notices were dropped', { dropped: 1 });
        });

        it('FR-019: hears another tab leave a notice, not a change of the meta', () => {
            const storage = configure();
            const changed = vi.fn();
            const subscription = storage.combinedNoticeChanges().subscribe(changed);
            window.dispatchEvent(
                new StorageEvent('storage', { key: `${META_KEY}.combined-notice`, storageArea: localStorage }),
            );
            window.dispatchEvent(new StorageEvent('storage', { key: META_KEY, storageArea: localStorage }));
            expect(changed).toHaveBeenCalledTimes(1);
            subscription.unsubscribe();
        });
    });

    describe('outbox of other tabs', () => {
        it('FR-019: hears another tab queue or answer a change, not a change of the meta', () => {
            const storage = configure();
            const changed = vi.fn();
            const subscription = storage.outboxChanges().subscribe(changed);
            window.dispatchEvent(new StorageEvent('storage', { key: `${OUTBOX}${ID_A}`, storageArea: localStorage }));
            window.dispatchEvent(new StorageEvent('storage', { key: META_KEY, storageArea: localStorage }));
            expect(changed).toHaveBeenCalledTimes(1);
            subscription.unsubscribe();
        });
    });

    describe('staged combine', () => {
        it('FR-005: the combined copy and its changes are written in one write, with the phase, and survive a reload', () => {
            const setItem = vi.spyOn(Storage.prototype, 'setItem');
            const storage = configure();
            storage.saveMeta({ ...META, owner: null });
            setItem.mockClear();

            expect(storage.stage(STAGED)).toBe(true);
            expect(setItem).toHaveBeenCalledTimes(1);
            setItem.mockRestore();

            expect(reload().loadMeta()).toEqual({
                ...META,
                owner: null,
                phase: 'combining',
                status: { status: 'combining' },
                staged: STAGED,
            });
        });

        it('FR-005: without a meta yet, staging starts one with no owner', () => {
            const storage = configure();
            expect(storage.stage(STAGED)).toBe(true);
            expect(storage.loadMeta()).toEqual({
                version: 1,
                owner: null,
                cursor: 0,
                phase: 'combining',
                staged: STAGED,
                status: { status: 'combining' },
                lastSuccessAt: null,
                quotaNoticeShown: false,
            });
        });

        it('Edge Cases (large first sync): a combine the browser cannot hold is refused and the previous meta stays', () => {
            const saved = new Map<string, string>();
            const small = {
                get length(): number {
                    return saved.size;
                },
                key: (index: number): string | null => [...saved.keys()][index] ?? null,
                getItem: (key: string): string | null => saved.get(key) ?? null,
                setItem: (key: string, value: string): void => {
                    if (value.length > 400) throw new Error('QuotaExceededError');
                    saved.set(key, value);
                },
                removeItem: (key: string): void => void saved.delete(key),
            };
            const storage = configure({ localStorage: small });
            const before = { ...META, owner: null, status: { status: 'off' } } as const;
            storage.saveMeta(before);

            expect(storage.stage(STAGED)).toBe(false);
            expect(storage.loadMeta()).toEqual(before);
        });

        it('Edge Cases (large first sync): with no meta before, a refused combine leaves none', () => {
            const small = {
                length: 0,
                key: (): null => null,
                getItem: (): null => null,
                setItem: (): void => {
                    throw new Error('QuotaExceededError');
                },
                removeItem: (): void => undefined,
            };
            const storage = configure({ localStorage: small });
            expect(storage.stage(STAGED)).toBe(false);
            expect(storage.loadMeta()).toBeNull();
        });

        it('FR-005: without any browser storage the whole app lives in memory, so the combine goes ahead there', () => {
            const storage = configure(null);
            expect(storage.stage(STAGED)).toBe(true);
            expect(storage.loadMeta()?.staged).toEqual(STAGED);
        });
    });
});
