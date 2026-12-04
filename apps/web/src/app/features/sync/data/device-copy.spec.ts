import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../../../core/logging/app-logger';
import { BrowserStorage } from '../../../core/storage/browser-storage';
import { AnnotationsStorage } from '../../annotations';
import { HistoryStorage, RememberedQuery } from '../../search';

import { SyncDeviceCopy } from './device-copy';
import { SyncStorage } from './sync-storage';
import { OutboxEntry, SyncMeta } from './sync.models';

const HISTORY_KEY = 'nasa-search.history.v1';
const ANNOTATIONS_KEY = 'nasa-search.annotations.v1';

const META: SyncMeta = {
    version: 1,
    owner: 'acc-1',
    cursor: 41,
    phase: 'ready',
    status: { status: 'up-to-date' },
    lastSuccessAt: 1_764_850_000_000,
    quotaNoticeShown: true,
};

function remembered(phrase: string, lastUsedAt = 2): RememberedQuery {
    return {
        phrase,
        words: phrase.split(' '),
        firstUsedAt: 1,
        lastUsedAt,
        useCount: 1,
        openCount: 0,
        lastMatchCount: 5,
    };
}

const WAITING: OutboxEntry = {
    accountId: 'acc-1',
    itemKey: 'phrase:moon',
    held: false,
    change: {
        op: 'phrase.remove',
        id: '0b6d8f3e-6c1a-4f2b-9a1e-3c5d7e9f1a2b',
        madeAt: 1_764_850_000_000,
        baseCursor: 41,
        phrase: 'moon',
    },
};

describe('SyncDeviceCopy', () => {
    let copy: SyncDeviceCopy;
    let storage: SyncStorage;
    let history: HistoryStorage;

    beforeEach(() => {
        localStorage.clear();
        TestBed.configureTestingModule({ providers: [{ provide: AppLogger, useValue: { warn: vi.fn() } }] });
        copy = TestBed.inject(SyncDeviceCopy);
        storage = TestBed.inject(SyncStorage);
        history = TestBed.inject(HistoryStorage);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        localStorage.clear();
    });

    /** The owner's copy as the app left it: shown, with a change waiting. */
    function ownersCopy(): { history: string | null; annotations: string | null } {
        storage.saveMeta(META);
        storage.putEntry(WAITING);
        history.save([remembered('mars rover')]);
        TestBed.inject(AnnotationsStorage).save({
            images: [{ id: 'PIA1', frameWidth: 800, frameHeight: 600 }],
            polygons: [],
        });
        return { history: localStorage.getItem(HISTORY_KEY), annotations: localStorage.getItem(ANNOTATIONS_KEY) };
    }

    it('FR-017: the profile holds an account copy while its meta names an owner, a combine or a hidden copy', () => {
        expect(copy.holdsAccountCopy()).toBe(false);
        storage.saveMeta({ ...META, owner: null });
        expect(copy.holdsAccountCopy()).toBe(false);
        storage.saveMeta(META);
        expect(copy.holdsAccountCopy()).toBe(true);
    });

    it('FR-017: hiding moves both documents, verbatim, next to the owner; the waiting changes stay; the device has no account', () => {
        const documents = ownersCopy();
        expect(copy.hide(null)).toBe(true);
        expect(localStorage.getItem(HISTORY_KEY)).toBeNull();
        expect(localStorage.getItem(ANNOTATIONS_KEY)).toBeNull();
        expect(storage.loadOutbox()).toEqual([WAITING]);
        expect(storage.loadMeta()).toEqual({
            version: 1,
            owner: null,
            cursor: 0,
            phase: 'ready',
            status: { status: 'failed', reason: 'session-expired', retryAt: null },
            lastSuccessAt: META.lastSuccessAt,
            quotaNoticeShown: false,
            hidden: {
                owner: 'acc-1',
                cursor: 41,
                lastSuccessAt: META.lastSuccessAt,
                quotaNoticeShown: true,
                ...documents,
            },
        });
        expect(copy.holdsAccountCopy()).toBe(true);
    });

    it('FR-017: what the page shows is newer than what is stored, so it is what is hidden', () => {
        ownersCopy();
        copy.hide({ phrases: [remembered('venus', 3)], annotations: { images: [], polygons: [] } });
        expect(copy.hiddenCopy()).toEqual({
            owner: 'acc-1',
            cursor: 41,
            phrases: [remembered('venus', 3)],
            annotations: { images: [], polygons: [] },
        });
    });

    it('FR-017: a browser that cannot hold the copy twice while it moves changes nothing', () => {
        const documents = ownersCopy();
        vi.spyOn(BrowserStorage.prototype, 'trySet').mockReturnValue(false);
        expect(copy.hide(null)).toBe(false);
        expect(storage.loadMeta()).toEqual(META);
        expect(localStorage.getItem(HISTORY_KEY)).toBe(documents.history);
    });

    it('a device without an account copy has nothing to hide', () => {
        history.save([remembered('venus')]);
        expect(copy.hide(null)).toBe(true);
        expect(storage.loadMeta()).toBeNull();
        expect(history.load()).toEqual([remembered('venus')]);
    });

    it('FR-017: the owner back with nothing made meanwhile gets the copy back, verbatim, and its meta', () => {
        const documents = ownersCopy();
        copy.hide(null);
        const restored = copy.unhide();
        expect(localStorage.getItem(HISTORY_KEY)).toBe(documents.history);
        expect(localStorage.getItem(ANNOTATIONS_KEY)).toBe(documents.annotations);
        expect(storage.loadMeta()).toEqual({ ...META, status: { status: 'sending' } });
        expect(restored).toMatchObject({
            phrases: [remembered('mars rover')],
            outbox: { pending: 1, held: 0 },
        });
        expect(copy.unhide()).toBeNull();
    });

    it('FR-020 (web review, 2026-12-04): writing out a copy says whether the browser held all of it', () => {
        const staged = {
            accountId: 'acc-1',
            cursor: 3,
            phrases: [],
            images: [],
            polygons: [],
            entries: [WAITING],
            summary: { phrasesAdded: 0, imagesAdded: 0, trimmed: [] },
        };
        expect(copy.finishCombine(staged).isStored).toBe(true);
        vi.spyOn(SyncStorage.prototype, 'putEntry').mockReturnValue(false);
        expect(copy.finishCombine(staged).isStored).toBe(false);
    });

    it('FR-017: a hide the page left half-way is finished; what was made since stays', () => {
        const documents = ownersCopy();
        copy.hide(null);
        // The page went away between the meta write and the removal of the documents.
        localStorage.setItem(HISTORY_KEY, documents.history ?? '');
        localStorage.setItem(ANNOTATIONS_KEY, '{"version":1,"images":[],"polygons":[]}');
        copy.finishHide();
        expect(localStorage.getItem(HISTORY_KEY)).toBeNull();
        expect(localStorage.getItem(ANNOTATIONS_KEY)).not.toBeNull();
    });
});
