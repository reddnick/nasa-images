import { BrowserContext, Route } from '@playwright/test';

import { AccountMock } from './account';

/**
 * A stateful fake of the two sync routes (sync plan «API contract»,
 * ADR-0009) on `context.route`, answering in the strict wire format the app
 * validates. One `SyncServer` may serve several browser contexts — several
 * devices of one account — each with its own account mock (its own session
 * cookie); accounts are told apart by email. Effective times, removals,
 * range clears, receipts and the quota follow ADR-0009 closely enough for
 * the browser journeys; the full rules are proven by the API's own e2e.
 */

type Json = Record<string, unknown>;

/** One day of clock skew (`MAX_CLOCK_AHEAD_MS` in `packages/contracts`). */
const MAX_CLOCK_AHEAD_MS = 24 * 60 * 60 * 1000;

interface Item {
    readonly kind: 'phrase' | 'image' | 'polygon';
    readonly key: string;
    seq: number;
    at: number;
    removed: boolean;
    record: Json | null;
    imageId: string | null;
}

interface Answer {
    readonly id: string;
    readonly outcome: 'applied' | 'superseded' | 'over-quota';
    readonly item: Item | null;
}

interface AccountData {
    seq: number;
    readonly items: Map<string, Item>;
    historyCleared: { at: number; seq: number } | null;
    readonly imagesCleared: Map<string, { at: number; seq: number }>;
    readonly receipts: Map<string, Answer>;
    /** How many times each change id was applied — "exactly once" (FR-015). */
    readonly applied: Map<string, number>;
}

export interface SyncServer {
    /** FR-027: annotated images an account may hold. */
    quotaLimit: number;
    /** Every sync request any device made: method, account and the number of changes pushed. */
    readonly requests: { readonly method: 'GET' | 'POST'; readonly email: string | null; readonly changes: number }[];
    /** The live phrases of the account, sorted. */
    phrases(email: string): string[];
    /** The live polygons of the account, by id, sorted. */
    polygons(email: string): string[];
    /** How many times the change was applied (receipts answer repeats without applying, FR-015). */
    appliedCount(email: string, changeId: string): number;
    /** Every change id applied for the account. */
    appliedIds(email: string): string[];
    /** Seeds the account with a phrase, as if another device had pushed it long ago. */
    seedPhrase(email: string, phrase: string, useCount?: number): void;
    /** Seeds the account with an image frame, as stored long ago — by an older service, it may be one this app cannot read. */
    seedImage(email: string, id: string): void;
    /** FR-023: the account and its data are gone. */
    erase(email: string): void;
}

export function createSyncServer(): SyncServer {
    const accounts = new Map<string, AccountData>();
    const requests: { method: 'GET' | 'POST'; email: string | null; changes: number }[] = [];
    const data = (email: string): AccountData => {
        let account = accounts.get(email);
        if (!account) {
            account = {
                seq: 0,
                items: new Map(),
                historyCleared: null,
                imagesCleared: new Map(),
                receipts: new Map(),
                applied: new Map(),
            };
            accounts.set(email, account);
        }
        return account;
    };
    const live = (email: string, kind: Item['kind']): string[] =>
        [...data(email).items.values()]
            .filter(item => item.kind === kind && !item.removed)
            .map(item => item.key)
            .sort();
    const server: SyncServer & { data: typeof data } = {
        quotaLimit: 500,
        requests,
        data,
        phrases: email => live(email, 'phrase'),
        polygons: email => live(email, 'polygon'),
        appliedCount: (email, changeId) => data(email).applied.get(changeId) ?? 0,
        appliedIds: email => [...data(email).applied.keys()],
        seedPhrase: (email, phrase, useCount = 1) => {
            const account = data(email);
            const at = Date.now() - 86_400_000;
            account.seq += 1;
            account.items.set(`phrase:${phrase}`, {
                kind: 'phrase',
                key: phrase,
                seq: account.seq,
                at,
                removed: false,
                imageId: null,
                record: { phrase, firstUsedAt: at, lastUsedAt: at, useCount, openCount: 0, lastMatchCount: 3 },
            });
        },
        seedImage: (email, id) => {
            const account = data(email);
            account.seq += 1;
            account.items.set(`image:${id}`, {
                kind: 'image',
                key: id,
                seq: account.seq,
                at: Date.now() - 86_400_000,
                removed: false,
                imageId: null,
                record: { id, frameWidth: 640, frameHeight: 480 },
            });
        },
        erase: email => void accounts.delete(email),
    };
    return server;
}

function recordOf(item: Item): Json {
    const base = { seq: item.seq, kind: item.kind, key: item.key };
    if (item.kind === 'image') return { ...base, image: item.record };
    if (item.kind === 'phrase')
        return item.removed ? { ...base, removed: true } : { ...base, removed: false, phrase: item.record };
    return item.removed
        ? { ...base, removed: true, imageId: item.imageId }
        : { ...base, removed: false, polygon: item.record };
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' ? value : 0);
const obj = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});

/** ADR-0009 «Effective time» and «Who wins», for one account, one push. */
function apply(account: AccountData, change: Json, offset: number, now: number, quotaLimit: number): Answer {
    const id = str(change['id']);
    const receipt = account.receipts.get(id);
    if (receipt) return receipt;
    const baseCursor = num(change['baseCursor']);
    const floor = (at: number, held: readonly ({ at: number; seq: number } | null | undefined)[]): number =>
        held.reduce((time, placed) => (placed && placed.seq <= baseCursor ? Math.max(time, placed.at + 1) : time), at);
    const effective = (held: readonly ({ at: number; seq: number } | null | undefined)[]): number =>
        floor(Math.min(num(change['madeAt']) + offset, now), held);
    const next = (): number => (account.seq += 1);
    const write = (key: string, item: Omit<Item, 'seq'>): Item => {
        const written = { ...item, seq: next() };
        account.items.set(key, written);
        return written;
    };
    const remember = (answer: Answer): Answer => {
        if (answer.outcome !== 'over-quota') {
            account.receipts.set(id, answer);
            if (answer.outcome === 'applied') account.applied.set(id, (account.applied.get(id) ?? 0) + 1);
        }
        return answer;
    };
    const annotated = (): Set<string> =>
        new Set(
            [...account.items.values()]
                .filter(item => item.kind === 'polygon' && !item.removed && item.imageId !== null)
                .map(item => item.imageId ?? ''),
        );

    switch (str(change['op'])) {
        case 'phrase.put':
        case 'phrase.remove': {
            const isPut = change['op'] === 'phrase.put';
            const phrase = isPut ? obj(change['phrase']) : {};
            const key = isPut ? str(phrase['phrase']) : str(change['phrase']);
            const current = account.items.get(`phrase:${key}`);
            const at = effective([current, account.historyCleared]);
            if (current && (current.at > at || (current.at === at && current.removed))) {
                return remember({ id, outcome: 'superseded', item: current });
            }
            if (isPut && account.historyCleared && at <= account.historyCleared.at) {
                const tombstone = write(`phrase:${key}`, {
                    kind: 'phrase',
                    key,
                    at: account.historyCleared.at,
                    removed: true,
                    record: null,
                    imageId: null,
                });
                return remember({ id, outcome: 'superseded', item: tombstone });
            }
            const item = write(`phrase:${key}`, {
                kind: 'phrase',
                key,
                at,
                removed: !isPut,
                record: isPut ? phrase : null,
                imageId: null,
            });
            return remember({ id, outcome: 'applied', item });
        }
        case 'history.clear': {
            const at = effective([account.historyCleared]);
            if (!account.historyCleared || at > account.historyCleared.at) {
                for (const item of [...account.items.values()]) {
                    if (item.kind === 'phrase' && !item.removed && item.at <= at) {
                        write(`phrase:${item.key}`, { ...item, removed: true, record: null, at });
                    }
                }
                account.historyCleared = { at, seq: next() };
            }
            return remember({ id, outcome: 'applied', item: null });
        }
        case 'image.put': {
            const image = obj(change['image']);
            const key = str(image['id']);
            const current = account.items.get(`image:${key}`);
            const at = effective([current]);
            if (current && current.at > at) return remember({ id, outcome: 'superseded', item: current });
            const item = write(`image:${key}`, {
                kind: 'image',
                key,
                at,
                removed: false,
                record: image,
                imageId: null,
            });
            return remember({ id, outcome: 'applied', item });
        }
        case 'polygon.put':
        case 'polygon.remove': {
            const isPut = change['op'] === 'polygon.put';
            const polygon = isPut ? obj(change['polygon']) : {};
            const key = isPut ? str(polygon['id']) : str(change['polygonId']);
            const imageId = isPut ? str(polygon['imageId']) : str(change['imageId']);
            const current = account.items.get(`polygon:${key}`);
            const marker = account.imagesCleared.get(imageId);
            const at = effective([current, marker]);
            if (current && (current.at > at || (current.at === at && current.removed))) {
                return remember({ id, outcome: 'superseded', item: current });
            }
            if (isPut && marker && at <= marker.at) {
                const tombstone = write(`polygon:${key}`, {
                    kind: 'polygon',
                    key,
                    at: marker.at,
                    removed: true,
                    record: null,
                    imageId,
                });
                return remember({ id, outcome: 'superseded', item: tombstone });
            }
            if (isPut && !annotated().has(imageId) && annotated().size >= quotaLimit) {
                return { id, outcome: 'over-quota', item: null };
            }
            if (isPut) {
                const image = obj(change['image']);
                write(`image:${imageId}`, {
                    kind: 'image',
                    key: imageId,
                    at,
                    removed: false,
                    record: image,
                    imageId: null,
                });
            }
            const item = write(`polygon:${key}`, {
                kind: 'polygon',
                key,
                at,
                removed: !isPut,
                record: isPut ? polygon : null,
                imageId,
            });
            return remember({ id, outcome: 'applied', item });
        }
        case 'image.clear': {
            const imageId = str(change['imageId']);
            const marker = account.imagesCleared.get(imageId);
            const at = effective([marker]);
            if (!marker || at > marker.at) {
                for (const item of [...account.items.values()]) {
                    if (item.kind === 'polygon' && item.imageId === imageId && !item.removed && item.at <= at) {
                        write(`polygon:${item.key}`, { ...item, removed: true, record: null, at });
                    }
                }
                account.imagesCleared.set(imageId, { at, seq: next() });
            }
            return remember({ id, outcome: 'applied', item: null });
        }
        default:
            throw new Error(`unknown op ${str(change['op'])}`);
    }
}

export interface SyncMock {
    /** Requests of this device. */
    readonly requests: { readonly method: 'GET' | 'POST'; readonly changes: number }[];
    /** Every sync request fails: `0` aborts the connection (the app reads it as offline), otherwise that status. */
    failAll(status: number | null): void;
    /** Answers wait until `release()`: changes stay "being sent". */
    hold(): void;
    release(): void;
}

/** Routes `/api/v1/sync/changes` of one browser context (one device) to `server`, behind `account`'s session. */
export async function mockSync(context: BrowserContext, account: AccountMock, server: SyncServer): Promise<SyncMock> {
    const requests: { method: 'GET' | 'POST'; changes: number }[] = [];
    let failure: number | null = null;
    let held: (() => void)[] | null = null;
    const internal = server as SyncServer & { data: (email: string) => AccountData };

    const reply = (route: Route, status: number, body: object): Promise<void> =>
        route.fulfill({
            status,
            headers: { 'cache-control': 'no-store' },
            contentType: 'application/json',
            body: JSON.stringify(body),
        });

    await context.route('**/api/v1/sync/changes**', async (route: Route) => {
        const request = route.request();
        const method = request.method() === 'POST' ? 'POST' : 'GET';
        const body = obj(method === 'POST' ? request.postDataJSON() : null);
        const changes = Array.isArray(body['changes']) ? body['changes'].map(obj) : [];
        if (held) await new Promise<void>(resolve => held?.push(resolve));
        if (failure === 0) return route.abort('failed').catch(() => undefined);
        if (failure !== null) {
            return reply(route, failure, { error: { code: 'internal.error', message: 'mocked failure' } });
        }
        const session = account.authorize();
        requests.push({ method, changes: changes.length });
        server.requests.push({ method, email: 'email' in session ? session.email : null, changes: changes.length });
        if (!('email' in session)) {
            return reply(route, 401, { error: { code: session.code, message: `mocked ${session.code}` } });
        }
        const data = internal.data(session.email);
        const now = Date.now();
        const quota = (): Json => {
            const images = new Set(
                [...data.items.values()].filter(i => i.kind === 'polygon' && !i.removed).map(i => i.imageId),
            );
            return { annotatedImages: images.size, limit: server.quotaLimit };
        };
        if (method === 'POST') {
            // FR-026 (owner 2026-12-05, QA re-test 2): a change still more than a day ahead once rebased onto this
            // clock — made more than a day after its push was sent — is refused with the path of each.
            const ahead = changes.flatMap((change, index) =>
                num(change['madeAt']) - num(body['sentAt']) > MAX_CLOCK_AHEAD_MS
                    ? [{ path: `changes.${index}.madeAt`, message: 'mocked: more than a day ahead' }]
                    : [],
            );
            if (ahead.length > 0) {
                return reply(route, 422, {
                    error: { code: 'validation.failed', message: 'The request is not valid.', details: ahead },
                });
            }
            const offset = now - num(body['sentAt']);
            const results = changes.map(change => {
                const answer = apply(data, change, offset, now, server.quotaLimit);
                if (answer.outcome === 'over-quota') return { id: answer.id, outcome: 'over-quota' };
                return {
                    id: answer.id,
                    outcome: answer.outcome,
                    ...(answer.item === null ? {} : { record: recordOf(answer.item) }),
                };
            });
            return reply(route, 200, {
                data: { results, trimmed: [], quota: quota(), serverTime: now, dataVersion: 1 },
            });
        }
        const query = new URL(request.url()).searchParams;
        const since = Number(query.get('since') ?? '0');
        const limit = Number(query.get('limit') ?? '500');
        const after = [...data.items.values()].filter(item => item.seq > since).sort((a, b) => a.seq - b.seq);
        const pageItems = after.slice(0, limit);
        const hasMore = after.length > limit;
        const cursor = hasMore ? (pageItems.at(-1)?.seq ?? since) : Math.max(since, data.seq);
        return reply(route, 200, {
            data: {
                records: pageItems.map(recordOf),
                cursor,
                hasMore,
                quota: quota(),
                serverTime: now,
                dataVersion: 1,
            },
        });
    });

    return {
        requests,
        failAll: status => {
            failure = status;
        },
        hold: () => {
            held = [];
        },
        release: () => {
            const waiting = held ?? [];
            held = null;
            waiting.forEach(resolve => resolve());
        },
    };
}
