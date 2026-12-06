import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

import { OFFLINE_CONFIG } from '../config/offline-config.token';
import { AppLogger } from '../logging/app-logger';
import { describeError } from '../logging/describe-error';

/** The saved-content database (docs/specs/platform/pwa/plan.md «Data model › Offline Store»). */
export const OFFLINE_DB_NAME = 'nasa-search-offline';
/** Changes with the stored shape (FR-017): an upgrade drops what the new shape cannot read. */
export const OFFLINE_DB_VERSION = 1;

/** `entries`: metadata, key path `key`, index `byLastUsed`; `payloads`: bodies, keyed by the entry's key. */
export type OfflineStoreName = 'entries' | 'payloads';

/**
 * Builds the current shape on any upgrade. Saved content is rebuilt from the network and user
 * data never lives here, so every store of an older shape is dropped rather than migrated (FR-017).
 */
export function upgradeOfflineDb(db: IDBDatabase): void {
    for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name);
    db.createObjectStore('entries', { keyPath: 'key' }).createIndex('byLastUsed', 'lastUsedAt');
    db.createObjectStore('payloads');
}

/** One IndexedDB request as a promise; awaiting it inside `transact` keeps the transaction alive. */
export function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        request.onsuccess = (): void => resolve(request.result);
        request.onerror = (): void => reject(request.error ?? new DOMException('IndexedDB request failed'));
    });
}

/**
 * IndexedDB behind one small door (ADR-0011). It opens the database once, through `DOCUMENT`,
 * and closes it as soon as a newer version asks (`versionchange`), so an old tab never blocks
 * a new build's upgrade; from then on this tab saves nothing until it reloads, and says so once
 * (FR-016, FR-017). An open that an older tab blocks, or that does not settle within
 * `openTimeoutMs`, answers "nothing saved" meanwhile; if it opens later, later calls use it.
 *
 * No IndexedDB, a refused open or a failed transaction (private mode, quota) all answer the
 * caller's fallback — "nothing saved" — and each kind of failure is logged once per session
 * (FR-027). Nothing here throws.
 */
@Injectable({ providedIn: 'root' })
export class OfflineDb {
    private readonly logger = inject(AppLogger);
    private readonly config = inject(OFFLINE_CONFIG);
    private readonly view = inject(DOCUMENT).defaultView;
    private connection: Promise<IDBDatabase | null> | null = null;
    private isRetired = false;
    private readonly warned = new Set<string>();

    /**
     * Runs `body` in one transaction over `stores` and answers its value once the transaction
     * has committed, or `fallback` when the database is unavailable or anything in it failed —
     * then the whole transaction is rolled back. `body` may await only IndexedDB requests
     * (`idbRequest`); awaiting anything else lets the transaction commit early.
     */
    async transact<T>(
        stores: readonly OfflineStoreName[],
        mode: IDBTransactionMode,
        body: (tx: IDBTransaction) => Promise<T>,
        fallback: T,
    ): Promise<T> {
        const db = await this.open();
        if (!db || this.isRetired) return fallback;

        let tx: IDBTransaction;
        try {
            tx = db.transaction(stores, mode);
        } catch (error: unknown) {
            this.warnOnce('Saved content: a transaction could not start; nothing was saved', error);
            return fallback;
        }
        const committed = new Promise<boolean>(resolve => {
            tx.oncomplete = (): void => resolve(true);
            tx.onabort = (): void => resolve(false);
        });

        try {
            const value = await body(tx);
            if (await committed) return value;
            this.warnOnce('Saved content: a transaction was aborted; nothing was saved', tx.error);
        } catch (error: unknown) {
            abortQuietly(tx);
            await committed;
            this.warnOnce('Saved content: a transaction failed; nothing was saved', error);
        }
        return fallback;
    }

    private open(): Promise<IDBDatabase | null> {
        this.connection ??= this.connect();
        return this.connection;
    }

    private connect(): Promise<IDBDatabase | null> {
        let factory: IDBFactory | undefined;
        try {
            factory = this.view?.indexedDB;
        } catch (error: unknown) {
            this.warnOnce('Saved content: IndexedDB cannot be reached; nothing is saved this session', error);
            return Promise.resolve(null);
        }
        if (!factory) {
            if (this.view) this.warnOnce('Saved content: this browser has no IndexedDB; nothing is saved', null);
            return Promise.resolve(null);
        }

        return new Promise<IDBDatabase | null>(resolve => {
            let isSettled = false;
            const settle = (db: IDBDatabase | null): boolean => {
                if (isSettled) return false;
                isSettled = true;
                clearTimeout(timer);
                resolve(db);
                return true;
            };
            const timer = setTimeout(() => {
                this.warnOnce('Saved content: IndexedDB did not open in time; nothing is saved until it does', null);
                settle(null);
            }, this.config.openTimeoutMs);

            let request: IDBOpenDBRequest;
            try {
                request = factory.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
            } catch (error: unknown) {
                this.warnOnce('Saved content: IndexedDB refused to open; nothing is saved this session', error);
                settle(null);
                return;
            }
            request.onupgradeneeded = (): void => upgradeOfflineDb(request.result);
            request.onblocked = (): void => {
                this.warnOnce(
                    'Saved content: an older tab holds the database; nothing is saved until it lets go',
                    null,
                );
                settle(null);
            };
            request.onsuccess = (): void => {
                const db = request.result;
                db.onversionchange = (): void => {
                    this.isRetired = true;
                    db.close();
                    this.warnOnce(
                        'Saved content: a newer version of the app took over; this tab saves nothing until it reloads',
                        null,
                    );
                };
                // Opened after the bounded wait answered "nothing saved": the calls from now on use it.
                if (!settle(db)) this.connection = Promise.resolve(db);
            };
            request.onerror = (): void => {
                this.warnOnce('Saved content: IndexedDB refused to open; nothing is saved this session', request.error);
                settle(null);
            };
        });
    }

    /** One line per kind of failure per session: the first of each explains every later "nothing saved" (FR-027). */
    private warnOnce(message: string, error: unknown): void {
        if (this.warned.has(message)) return;
        this.warned.add(message);
        this.logger.warn(message, error === null ? {} : { error: describeError(error) });
    }
}

/** A transaction that already finished cannot be aborted, and need not be. */
function abortQuietly(tx: IDBTransaction): void {
    try {
        tx.abort();
    } catch {
        // already committed or aborted
    }
}
