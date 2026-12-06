import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';

import { AppLogger } from '../logging/app-logger';

import { idbRequest, OFFLINE_DB_NAME, OFFLINE_DB_VERSION, OfflineDb, upgradeOfflineDb } from './offline-db';

describe('OfflineDb', () => {
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    function configure(view: unknown): OfflineDb {
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                { provide: DOCUMENT, useValue: { defaultView: view } },
                { provide: AppLogger, useValue: logger },
            ],
        });
        return TestBed.inject(OfflineDb);
    }

    function open(factory: IDBFactory, version: number, upgrade?: (db: IDBDatabase) => void): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            const request = factory.open(OFFLINE_DB_NAME, version);
            request.onupgradeneeded = (): void => upgrade?.(request.result);
            request.onsuccess = (): void => resolve(request.result);
            request.onerror = (): void => reject(request.error ?? new Error('open failed'));
        });
    }

    async function writeAndRead(db: OfflineDb): Promise<string | null> {
        const written = await db.transact(
            ['payloads'],
            'readwrite',
            async tx => {
                await idbRequest(tx.objectStore('payloads').put('body', 'k'));
                return true;
            },
            false,
        );
        if (!written) return null;
        return db.transact(
            ['payloads'],
            'readonly',
            async tx => {
                const value: unknown = await idbRequest(tx.objectStore('payloads').get('k'));
                return typeof value === 'string' ? value : null;
            },
            null,
        );
    }

    it('FR-017: opens the saved-content database with its metadata and body stores', async () => {
        const factory = new IDBFactory();
        const db = configure({ indexedDB: factory });

        expect(await writeAndRead(db)).toBe('body');

        const raw = await open(factory, OFFLINE_DB_VERSION);
        expect(OFFLINE_DB_NAME).toBe('nasa-search-offline');
        expect([...raw.objectStoreNames].sort()).toEqual(['entries', 'payloads']);
        const entries = raw.transaction('entries').objectStore('entries');
        expect(entries.keyPath).toBe('key');
        expect(entries.index('byLastUsed').keyPath).toBe('lastUsedAt');
        raw.close();
    });

    it('FR-017: an upgrade drops every store of the older shape, so nothing saved before is shown broken', async () => {
        const factory = new IDBFactory();
        const old = await open(factory, 1, raw => {
            raw.createObjectStore('legacy');
            raw.createObjectStore('payloads').put('old body', 'k');
        });
        old.close();

        const upgraded = await open(factory, 2, upgradeOfflineDb);

        expect([...upgraded.objectStoreNames].sort()).toEqual(['entries', 'payloads']);
        const left: unknown = await idbRequest(upgraded.transaction('payloads').objectStore('payloads').count());
        expect(left).toBe(0);
        upgraded.close();
    });

    it('FR-016, FR-017: a newer version opening the database is never blocked, and this tab then saves nothing', async () => {
        const factory = new IDBFactory();
        const db = configure({ indexedDB: factory });
        expect(await writeAndRead(db)).toBe('body');

        const newer = await open(factory, OFFLINE_DB_VERSION + 1, upgradeOfflineDb);

        expect(await writeAndRead(db)).toBeNull();
        newer.close();
    });

    it('FR-016, FR-017: a database already upgraded by a newer build answers "nothing saved"', async () => {
        const factory = new IDBFactory();
        (await open(factory, OFFLINE_DB_VERSION + 1, upgradeOfflineDb)).close();
        const db = configure({ indexedDB: factory });

        expect(await writeAndRead(db)).toBeNull();
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-027: without IndexedDB every call answers "nothing saved", reported once', async () => {
        const db = configure({});

        expect(await writeAndRead(db)).toBeNull();
        expect(await writeAndRead(db)).toBeNull();
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-027: without a window every call answers "nothing saved" and nothing throws', async () => {
        const db = configure(null);
        expect(await writeAndRead(db)).toBeNull();
    });

    it('FR-027: a browser that refuses to reach IndexedDB (private mode) answers "nothing saved"', async () => {
        const db = configure({
            get indexedDB(): IDBFactory {
                throw new DOMException('denied', 'SecurityError');
            },
        });
        expect(await writeAndRead(db)).toBeNull();
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-027: a refused open answers "nothing saved", reported once however often it is asked', async () => {
        const factory = new IDBFactory();
        vi.spyOn(factory, 'open').mockImplementation(() => {
            throw new DOMException('quota', 'QuotaExceededError');
        });
        const db = configure({ indexedDB: factory });

        expect(await writeAndRead(db)).toBeNull();
        expect(await writeAndRead(db)).toBeNull();
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-027: a failure inside a transaction rolls the whole transaction back and answers the fallback', async () => {
        const factory = new IDBFactory();
        const db = configure({ indexedDB: factory });

        const outcome = await db.transact(
            ['payloads'],
            'readwrite',
            async tx => {
                await idbRequest(tx.objectStore('payloads').put('body', 'k'));
                await idbRequest(tx.objectStore('payloads').add('again', 'k'));
                return true;
            },
            false,
        );

        expect(outcome).toBe(false);
        const left = await db.transact(
            ['payloads'],
            'readonly',
            tx => idbRequest(tx.objectStore('payloads').count()),
            -1,
        );
        expect(left).toBe(0);
        expect(logger.warn).toHaveBeenCalledTimes(1);
    });

    it('FR-027: a body that throws aborts what it wrote', async () => {
        const factory = new IDBFactory();
        const db = configure({ indexedDB: factory });

        const outcome = await db.transact(
            ['payloads'],
            'readwrite',
            async tx => {
                await idbRequest(tx.objectStore('payloads').put('body', 'k'));
                throw new Error('budget scan failed');
            },
            'fallback',
        );

        expect(outcome).toBe('fallback');
        const left = await db.transact(
            ['payloads'],
            'readonly',
            tx => idbRequest(tx.objectStore('payloads').count()),
            -1,
        );
        expect(left).toBe(0);
    });
});
