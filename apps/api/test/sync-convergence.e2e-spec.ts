import { clientOf, newEmail, sessionCookie } from './support/http.js';
import { radians, SyncDevice } from './support/sync-device.js';
import { createTestApp, type TestApp } from './support/test-app.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A small seeded PRNG (mulberry32): the same run every time, and a failing seed can be replayed. */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let r = Math.imul(state ^ (state >>> 15), 1 | state);
        r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
}

describe('Sync convergence (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        // Scripted devices sync many times per (fake) minute; the push rate limit is not what is tested here.
        t = await createTestApp({ syncPushesPerMinute: 1_000_000 });
    });
    afterAll(() => t.close());

    /** One account signed in on one device per skew (each its own session), plus nothing synced yet. */
    async function devicesOf(...skews: number[]): Promise<SyncDevice[]> {
        const email = newEmail();
        await clientOf(t.app).signUp(email).expect(201);
        const devices: SyncDevice[] = [];
        for (const skew of skews) {
            const cookie = sessionCookie(await clientOf(t.app).signIn(email).expect(201));
            devices.push(new SyncDevice(t.app, cookie, t.clock, skew));
        }
        return devices;
    }

    /** Two devices that both show one polygon, drawn on the first and pulled by the second. */
    async function sharedPolygon(skewA: number, skewB: number): Promise<[SyncDevice, SyncDevice, string]> {
        const [a, b] = await devicesOf(skewA, skewB);
        if (!a || !b) throw new Error('two devices expected');
        const id = a.drawPolygon('PIA12235', 1);
        await a.sync();
        await b.sync();
        t.clock.advance(MINUTE);
        return [a, b, id];
    }

    describe('User Story 5', () => {
        it.each([
            ['the earlier change arrives first', false],
            ['the later change arrives first', true],
        ])(
            'FR-011 (1): moved on A, later rotated on B — both show B’s version whole; %s',
            async (_order, laterFirst) => {
                const [a, b, id] = await sharedPolygon(0, 0);
                a.movePolygon(id, 50, 2);
                t.clock.advance(MINUTE);
                b.rotatePolygon(id, 30, 3);
                t.clock.advance(MINUTE);

                for (const device of laterFirst ? [b, a, b] : [a, b, a]) await device.sync();

                expect(a.polygons.get(id)).toMatchObject({
                    rotation: radians(30),
                    order: 3,
                    vertices: [{ x: 10, y: 10 }, {}, {}],
                });
                expect(a.data()).toEqual(b.data());
            },
        );

        it('FR-011 (2): A changes one polygon and B another of the same image — both changes are kept', async () => {
            const [a, b, first] = await sharedPolygon(0, 0);
            const second = b.drawPolygon('PIA12235', 2);
            await b.sync();
            await a.sync();
            t.clock.advance(MINUTE);

            a.movePolygon(first, 40, 3);
            b.rotatePolygon(second, 90, 4);
            t.clock.advance(MINUTE);
            for (const device of [a, b, a]) await device.sync();

            expect(a.polygons.get(first)).toMatchObject({ order: 3 });
            expect(a.polygons.get(second)).toMatchObject({ rotation: radians(90), order: 4 });
            expect(a.data()).toEqual(b.data());
        });

        it('FR-012 (3): deleted on one device and moved earlier on another — it stays deleted', async () => {
            const [a, b, id] = await sharedPolygon(0, 0);
            a.movePolygon(id, 50, 2); // offline, earlier
            t.clock.advance(MINUTE);
            b.deletePolygon(id);
            t.clock.advance(MINUTE);

            await b.sync();
            await a.sync(); // the earlier move arrives after the deletion
            await b.sync();

            expect(a.polygons.has(id)).toBe(false);
            expect(b.polygons.has(id)).toBe(false);
            expect(a.superseded).toBe(1);
        });

        it.each([
            ['both clocks right', 0, 0],
            ['A five hours fast', 5 * HOUR, 0],
            ['A five hours slow, B five hours fast', -5 * HOUR, 5 * HOUR],
            ['B five hours slow', 0, -5 * HOUR],
            // QA 2026-12-05 re-test 2 BUG 2: FR-014 holds for clocks off by more than the day FR-026 allows.
            ['A two days fast, B three days slow', 2 * DAY, -3 * DAY],
        ])(
            'FR-014 (4): with %s, the change made later still wins — the outcome of correct clocks',
            async (_clocks, skewA, skewB) => {
                const [a, b, id] = await sharedPolygon(skewA, skewB);
                a.movePolygon(id, 50, 2);
                t.clock.advance(MINUTE);
                b.rotatePolygon(id, 30, 3);
                t.clock.advance(MINUTE);

                for (const device of [b, a, b]) await device.sync();

                expect(a.polygons.get(id)).toMatchObject({ rotation: radians(30), order: 3 });
                expect(a.data()).toEqual(b.data());
            },
        );
    });

    describe('SC-004: 200 random changes on three devices with skewed clocks', () => {
        /** `SYNC_CONVERGENCE_SEEDS=1,2,3` replays other seeds by hand; the suite runs one. */
        const SEEDS = (process.env['SYNC_CONVERGENCE_SEEDS'] ?? '20261204').split(',').map(Number);
        const CHANGES = 200;
        const PHRASES = Array.from({ length: 25 }, (_, i) => `phrase ${i}`);
        const IMAGES = ['PIA1', 'PIA2', 'PIA3'];
        /** Draws per image over the whole run stay at most the 20-polygon cap, so the cap never trims. */
        const MAX_DRAWS_PER_IMAGE = 20;

        interface Event {
            readonly at: number;
            readonly stamp: number | null; // null = removed
        }

        it.each(SEEDS)(
            'FR-011, FR-012, FR-014: every device ends identical, and only items changed after their removal come back (seed %i)',
            async seed => {
                const random = seeded(seed);
                const pick = <T>(items: readonly T[]): T | undefined => items[Math.floor(random() * items.length)];
                // Three devices skewed −60 / 0 / +45 min, and an observer of the same account that only reads at the end.
                const [observer, ...devices] = await devicesOf(0, -60 * MINUTE, 0, 45 * MINUTE);
                if (!observer) throw new Error('no observer');
                const online = devices.map(() => true);
                // The oracle: every change in true (server) time; the latest event of an item decides it.
                const phraseEvents = new Map<string, Event[]>();
                const polygonEvents = new Map<string, Event[]>();
                const polygonImage = new Map<string, string>();
                const historyClears: number[] = [];
                const imageClears = new Map<string, number[]>();
                const draws = new Map<string, number>();
                const record = (log: Map<string, Event[]>, key: string, stamp: number | null): void => {
                    log.set(key, [...(log.get(key) ?? []), { at: t.clock.now().getTime(), stamp }]);
                };
                let removals = 0;

                for (let stamp = 1; stamp <= CHANGES; stamp++) {
                    t.clock.advance(SECOND + Math.floor(random() * 2 * SECOND));
                    const index = Math.floor(random() * devices.length);
                    const device = devices[index];
                    if (!device) throw new Error('no device');
                    if (random() < 0.1) online[index] = !online[index];

                    const roll = random();
                    const localPhrases = [...device.phrases.keys()];
                    const localPolygons = [...device.polygons.keys()];
                    const drawable = IMAGES.filter(image => (draws.get(image) ?? 0) < MAX_DRAWS_PER_IMAGE);
                    const annotated = IMAGES.filter(image =>
                        [...device.polygons.values()].some(p => p.imageId === image),
                    );
                    const phrase = pick(localPhrases);
                    const polygon = pick(localPolygons);
                    const image = pick(drawable);
                    const cleared = pick(annotated);

                    if (roll < 0.12 && phrase !== undefined) {
                        device.removePhrase(phrase);
                        record(phraseEvents, phrase, null);
                        removals++;
                    } else if (roll < 0.15) {
                        device.clearHistory();
                        historyClears.push(t.clock.now().getTime());
                        removals++;
                    } else if (roll < 0.3 && image !== undefined) {
                        const id = device.drawPolygon(image, stamp);
                        draws.set(image, (draws.get(image) ?? 0) + 1);
                        polygonImage.set(id, image);
                        record(polygonEvents, id, stamp);
                    } else if (roll < 0.45 && polygon !== undefined) {
                        device.movePolygon(polygon, Math.floor(random() * 20) - 10, stamp);
                        record(polygonEvents, polygon, stamp);
                    } else if (roll < 0.53 && polygon !== undefined) {
                        device.rotatePolygon(polygon, Math.floor(random() * 360), stamp);
                        record(polygonEvents, polygon, stamp);
                    } else if (roll < 0.61 && polygon !== undefined) {
                        device.deletePolygon(polygon);
                        record(polygonEvents, polygon, null);
                        removals++;
                    } else if (roll < 0.65 && cleared !== undefined) {
                        device.clearImage(cleared);
                        imageClears.set(cleared, [...(imageClears.get(cleared) ?? []), t.clock.now().getTime()]);
                        removals++;
                    } else {
                        const used = pick(PHRASES) ?? 'phrase 0';
                        device.usePhrase(used, stamp);
                        record(phraseEvents, used, stamp);
                    }

                    if (online[index] && random() < 0.4) await device.sync();
                }

                // Everyone comes back online: one round sends every outbox, the second brings every device level.
                for (let round = 0; round < 2; round++) for (const device of devices) await device.sync();
                await observer.pull();

                /** What the latest event of each item says it should be: its stamp if put, absent if removed. */
                function expected(
                    log: Map<string, Event[]>,
                    clearsOf: (key: string) => readonly number[],
                ): Record<string, number> {
                    const live: Record<string, number> = {};
                    for (const [key, events] of log) {
                        const cleared: Event[] = clearsOf(key).map(at => ({ at, stamp: null }));
                        const latest = [...events, ...cleared].sort((x, y) => x.at - y.at).at(-1);
                        if (latest !== undefined && latest.stamp !== null) live[key] = latest.stamp;
                    }
                    return live;
                }
                const account = observer.data();

                for (const device of devices) expect(device.data()).toEqual(account);
                expect(
                    Object.fromEntries(Object.entries(account.phrases).map(([key, p]) => [key, p.lastMatchCount])),
                ).toEqual(expected(phraseEvents, () => historyClears));
                expect(Object.fromEntries(Object.entries(account.polygons).map(([key, p]) => [key, p.order]))).toEqual(
                    expected(polygonEvents, key => imageClears.get(polygonImage.get(key) ?? '') ?? []),
                );
                expect(devices.map(device => device.pending)).toEqual([0, 0, 0]);
                // The run is not trivial: removals happened and some changes lost a conflict.
                expect(removals).toBeGreaterThan(20);
                expect(devices.reduce((sum, device) => sum + device.superseded, 0)).toBeGreaterThan(0);
            },
        );
    });
});
