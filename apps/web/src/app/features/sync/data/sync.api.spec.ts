import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, Observable } from 'rxjs';

import { ACCOUNT_API_BASE_URL } from '../../../core/config/account-api-base-url.token';
import { AppError, isAppError } from '../../../core/error/app-error';
import { errorInterceptor } from '../../../core/http/error.interceptor';
import { REPORTS_SESSION_LOSS, RETRY_POLICY } from '../../../core/http/http-context.tokens';
import { AppLogger } from '../../../core/logging/app-logger';

import { toSyncFailure } from './sync-errors';
import { SYNC_REQUEST_TIMEOUT_MS, SyncApi } from './sync.api';
import { WireChange } from './sync.schemas';

const BASE = 'https://accounts.test/api/v1';
const CHANGE_ID = '0b6d8f3e-6c1a-4f2b-9a1e-3c5d7e9f1a2b';
const OTHER_ID = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';

const PHRASE = {
    phrase: 'moon landing',
    firstUsedAt: 1_764_763_200_000,
    lastUsedAt: 1_764_850_000_000,
    useCount: 3,
    openCount: 1,
    lastMatchCount: 412,
};
const CHANGE: WireChange = {
    op: 'phrase.put',
    id: CHANGE_ID,
    madeAt: 1_764_850_000_000,
    baseCursor: 40,
    phrase: PHRASE,
};
const QUOTA = { annotatedImages: 12, limit: 500 };
const IMAGE = { id: 'PIA1', frameWidth: 800, frameHeight: 600 };

function pushResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        results: [
            {
                id: CHANGE_ID,
                outcome: 'applied',
                record: { seq: 41, kind: 'phrase', key: 'moon landing', removed: false, phrase: PHRASE },
            },
            { id: OTHER_ID, outcome: 'over-quota' },
        ],
        trimmed: [{ imageId: 'PIA12235', title: 'Gale crater' }],
        quota: QUOTA,
        serverTime: 1_764_850_000_500,
        dataVersion: 1,
        ...overrides,
    };
}

function pullResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        records: [
            { seq: 42, kind: 'phrase', key: 'moon landing', removed: false, phrase: PHRASE },
            { seq: 43, kind: 'polygon', key: '7f3a', removed: true, imageId: 'PIA12235' },
        ],
        cursor: 43,
        hasMore: false,
        quota: QUOTA,
        serverTime: 1_764_850_000_500,
        dataVersion: 1,
        ...overrides,
    };
}

describe('SyncApi', () => {
    let api: SyncApi;
    let backend: HttpTestingController;
    let logger: { warn: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

    beforeEach(() => {
        logger = { warn: vi.fn(), error: vi.fn() };
        TestBed.configureTestingModule({
            providers: [
                provideHttpClient(withInterceptors([errorInterceptor])),
                provideHttpClientTesting(),
                { provide: ACCOUNT_API_BASE_URL, useValue: BASE },
                { provide: AppLogger, useValue: logger },
            ],
        });
        api = TestBed.inject(SyncApi);
        backend = TestBed.inject(HttpTestingController);
    });

    afterEach(() => {
        backend.verify();
        vi.useRealTimers();
    });

    function failure<T>(source: Observable<T>): Promise<AppError> {
        return firstValueFrom(source).then(
            () => Promise.reject(new Error('expected an error')),
            (error: unknown) => (isAppError(error) ? error : Promise.reject(new Error('expected an AppError'))),
        );
    }

    function expectCall(method: string): ReturnType<HttpTestingController['expectOne']> {
        const call = backend.expectOne(
            (request: HttpRequest<unknown>) => request.method === method && request.url === `${BASE}/sync/changes`,
        );
        expect(call.request.withCredentials).toBe(true);
        return call;
    }

    describe('push', () => {
        it('FR-008, FR-015: posts the changes with the data version and the device clock at sending', async () => {
            const result = firstValueFrom(api.push([CHANGE], 1_764_850_001_000));
            const call = expectCall('POST');
            expect(call.request.body).toEqual({ dataVersion: 1, sentAt: 1_764_850_001_000, changes: [CHANGE] });
            call.flush({ data: pushResult() });
            await expect(result).resolves.toEqual(pushResult());
        });

        it('FR-017, FR-024: reports a lost session like every account request and leaves retries to sync', () => {
            void firstValueFrom(api.push([CHANGE], 1)).catch(() => undefined);
            const call = expectCall('POST');
            expect(call.request.context.get(REPORTS_SESSION_LOSS)).toBe(true);
            expect(call.request.context.get(RETRY_POLICY)).toBeNull();
            call.flush({ data: pushResult() });
        });

        it('FR-026: an answer with a field this version does not know is unreadable, never stripped', async () => {
            const result = failure(api.push([CHANGE], 1));
            expectCall('POST').flush({ data: pushResult({ surprise: true }) });
            const error = await result;
            expect(error.code).toBe('response.invalid');
            expect(toSyncFailure(error)).toEqual({ kind: 'failed', reason: 'unreadable' });
        });

        it('FR-026: an answer in a newer data version asks for a reload', async () => {
            const result = failure(api.push([CHANGE], 1));
            expectCall('POST').flush({ data: pushResult({ dataVersion: 2 }) });
            expect(toSyncFailure(await result)).toEqual({ kind: 'failed', reason: 'reload-required' });
        });

        it('FR-026: a refused batch keeps the API code and its field issues', async () => {
            const result = failure(api.push([CHANGE], 1));
            expectCall('POST').flush(
                {
                    error: {
                        code: 'validation.failed',
                        message: 'x',
                        details: [{ path: 'changes.0.phrase', message: 'Too short' }],
                    },
                },
                { status: 422, statusText: 'Unprocessable Entity' },
            );
            const error = await result;
            expect(error).toMatchObject({ code: 'request.rejected', status: 422, apiCode: 'validation.failed' });
            expect(toSyncFailure(error)).toEqual({ kind: 'failed', reason: 'rejected' });
        });

        it('FR-016: no answer within the time limit fails as unavailable and aborts the request', async () => {
            vi.useFakeTimers();
            const result = failure(api.push([CHANGE], 1));
            const call = expectCall('POST');
            await vi.advanceTimersByTimeAsync(SYNC_REQUEST_TIMEOUT_MS);
            const error = await result;
            expect(toSyncFailure(error)).toEqual({ kind: 'failed', reason: 'unavailable' });
            expect(call.cancelled).toBe(true);
        });
    });

    describe('pull', () => {
        function expectPull(): ReturnType<HttpTestingController['expectOne']> {
            const call = expectCall('GET');
            expect(call.request.params.get('since')).toBe('40');
            expect(call.request.params.get('limit')).toBe('500');
            expect(call.request.params.get('dataVersion')).toBe('1');
            return call;
        }

        it('FR-009: reads the records after the cursor, one page, in the data version this app speaks', async () => {
            const result = firstValueFrom(api.pull(40, 500));
            expectPull().flush({ data: pullResult() });
            await expect(result).resolves.toEqual(pullResult());
        });

        it('FR-009: an empty page keeps the cursor where it was', async () => {
            const result = firstValueFrom(api.pull(40, 500));
            expectPull().flush({ data: pullResult({ records: [], cursor: 40 }) });
            await expect(result).resolves.toMatchObject({ records: [], cursor: 40 });
        });

        it('FR-026 (re-review 2026-12-05): a record this version cannot read is skipped and logged without its content; the rest is kept and the cursor moves', async () => {
            const result = firstValueFrom(api.pull(40, 500));
            const longId = 'x'.repeat(201);
            const broken = { seq: 42, kind: 'phrase', key: 'Moon  Landing', removed: false, phrase: PHRASE };
            const tooLong = { seq: 43, kind: 'image', key: longId, image: { ...IMAGE, id: longId } };
            const good = { seq: 44, kind: 'image', key: 'PIA1', image: IMAGE };
            expectPull().flush({ data: pullResult({ records: [broken, tooLong, good], cursor: 45 }) });
            await expect(result).resolves.toEqual(pullResult({ records: [good], cursor: 45 }));
            expect(logger.warn).toHaveBeenCalledExactlyOnceWith('Sync skipped records this version cannot read', {
                skipped: [
                    { index: 0, seq: 42, kind: 'phrase', reason: expect.any(String) },
                    { index: 1, seq: 43, kind: 'image', reason: expect.stringContaining('key') },
                ],
            });
            expect(JSON.stringify(logger.warn.mock.calls)).not.toMatch(/Moon {2}Landing|xxxxxxxx/);
        });

        it('FR-026: a page whose own fields this version cannot read is still refused whole', async () => {
            for (const page of [
                pullResult({ extra: true }),
                pullResult({ records: 'none' }),
                pullResult({ quota: {} }),
            ]) {
                const result = failure(api.pull(40, 500));
                expectPull().flush({ data: page });
                expect(toSyncFailure(await result)).toEqual({ kind: 'failed', reason: 'unreadable' });
            }
        });

        it('FR-026: a page in a newer data version asks for a reload even when its records are unreadable here', async () => {
            const result = failure(api.pull(40, 500));
            expectPull().flush({ data: pullResult({ dataVersion: 2, records: [{ seq: 41, kind: 'note' }] }) });
            expect(toSyncFailure(await result)).toEqual({ kind: 'failed', reason: 'reload-required' });
        });

        it('FR-026: a page in a newer data version asks for a reload', async () => {
            const result = failure(api.pull(40, 500));
            expectPull().flush({ data: pullResult({ dataVersion: 2 }) });
            expect(toSyncFailure(await result)).toEqual({ kind: 'failed', reason: 'reload-required' });
        });

        it('FR-009: a page whose records are not after the asked cursor, in order, is unreadable', async () => {
            for (const page of [
                pullResult({ cursor: 39, records: [] }),
                pullResult({ records: [{ seq: 40, kind: 'image', key: 'PIA1', image: IMAGE }], cursor: 40 }),
                pullResult({
                    records: [
                        { seq: 43, kind: 'image', key: 'PIA1', image: IMAGE },
                        { seq: 42, kind: 'image', key: 'PIA1', image: IMAGE },
                    ],
                }),
                pullResult({ records: [{ seq: 44, kind: 'image', key: 'PIA1', image: IMAGE }], cursor: 43 }),
            ]) {
                const result = failure(api.pull(40, 500));
                expectPull().flush({ data: page });
                expect((await result).code).toBe('response.invalid');
            }
        });

        it('FR-009: a restored account behind this cursor answers cursor-ahead — pull again from 0', async () => {
            const result = failure(api.pull(40, 500));
            expectPull().flush(
                { error: { code: 'sync.cursor-ahead', message: 'x' } },
                { status: 409, statusText: 'Conflict' },
            );
            expect(toSyncFailure(await result)).toEqual({ kind: 'cursor-ahead' });
        });

        it('FR-017: a 401 keeps its API code for the session interceptor and sync', async () => {
            const result = failure(api.pull(40, 500));
            expectPull().flush(
                { error: { code: 'auth.session-expired', message: 'x' } },
                { status: 401, statusText: 'Unauthorized' },
            );
            expect(toSyncFailure(await result)).toEqual({ kind: 'failed', reason: 'session-expired' });
        });
    });
});
