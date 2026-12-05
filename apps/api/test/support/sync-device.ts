import { randomUUID } from 'node:crypto';

import {
    type ImageRecord,
    type PhraseRecord,
    type PolygonRecord,
    pullResultSchema,
    pushResultSchema,
    type SyncRecord,
    type WireChange,
} from '@nasa-search/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import type { FakeClock } from './fake-clock.js';

const CHANGES = '/api/v1/sync/changes';
const PUSH_BATCH = 100;

/** What a device shows: the phrases, and the annotated images with their polygons. */
export interface DeviceData {
    readonly phrases: Readonly<Record<string, PhraseRecord>>;
    readonly polygons: Readonly<Record<string, PolygonRecord>>;
    /** Images that hold at least one polygon — what the user sees as annotated. */
    readonly images: Readonly<Record<string, ImageRecord>>;
}

/**
 * A scripted device for the sync e2e suites (plan § Verification, SC-004):
 * its own copy, an outbox holding the newest change per item, a cursor, and
 * a clock `skewMs` off the server's. It behaves as the web plan says a
 * device does — pushes its outbox, applies each answer's record, pulls
 * every page after its cursor and skips items it still has a change
 * waiting for — without the browser.
 */
export class SyncDevice {
    readonly phrases = new Map<string, PhraseRecord>();
    readonly images = new Map<string, ImageRecord>();
    readonly polygons = new Map<string, PolygonRecord>();
    /** Item key → the newest change for that item not yet acknowledged. */
    private readonly outbox = new Map<string, WireChange>();
    private cursor = 0;
    /** Pushed changes the account answered `superseded`: conflicts this device lost. */
    superseded = 0;

    constructor(
        private readonly app: NestExpressApplication,
        private readonly cookie: string,
        private readonly serverClock: FakeClock,
        readonly skewMs: number,
    ) {}

    /** The device's own clock. */
    now(): number {
        return this.serverClock.now().getTime() + this.skewMs;
    }

    get pending(): number {
        return this.outbox.size;
    }

    // --- what the user does (each queues its change) -------------------------

    /** Remembers or reuses a phrase; `stamp` marks this version for the test's oracle. */
    usePhrase(phrase: string, stamp: number): void {
        const known = this.phrases.get(phrase);
        const record: PhraseRecord = {
            phrase,
            // As the web device does (toPhraseRecord): a first use from a device whose clock ran ahead is brought back.
            firstUsedAt: Math.min(known?.firstUsedAt ?? this.now(), this.now()),
            lastUsedAt: this.now(),
            useCount: (known?.useCount ?? 0) + 1,
            openCount: known?.openCount ?? 0,
            lastMatchCount: stamp,
        };
        this.phrases.set(phrase, record);
        this.queue(`phrase:${phrase}`, { op: 'phrase.put', ...this.made(), phrase: record });
    }

    removePhrase(phrase: string): void {
        this.phrases.delete(phrase);
        this.queue(`phrase:${phrase}`, { op: 'phrase.remove', ...this.made(), phrase });
    }

    clearHistory(): void {
        this.phrases.clear();
        this.queue('history', { op: 'history.clear', ...this.made() });
    }

    /**
     * Closes a new polygon on an image; returns its id. `stamp` marks this version (as `order`: a whole number
     * with no upper bound, where `colorIndex` is a palette index since the bounds of 2026-12-04).
     */
    drawPolygon(imageId: string, stamp: number): string {
        const image = this.images.get(imageId) ?? { id: imageId, frameWidth: 800, frameHeight: 600 };
        this.images.set(imageId, image);
        const polygon: PolygonRecord = {
            id: randomUUID(),
            imageId,
            vertices: [
                { x: 10, y: 10 },
                { x: 200, y: 10 },
                { x: 10, y: 200 },
            ],
            rotation: 0,
            colorIndex: 0,
            order: stamp,
            createdAt: this.now(),
            changedAt: this.now(),
        };
        this.putPolygon(polygon);
        return polygon.id;
    }

    movePolygon(polygonId: string, dx: number, stamp: number): void {
        const polygon = this.polygons.get(polygonId);
        if (!polygon) throw new Error(`no polygon ${polygonId} on this device`);
        const vertices = polygon.vertices.map(v => ({ x: v.x + dx, y: v.y + dx }));
        this.putPolygon({ ...polygon, vertices, order: stamp, ...this.changedNow(polygon.createdAt) });
    }

    rotatePolygon(polygonId: string, degrees: number, stamp: number): void {
        const polygon = this.polygons.get(polygonId);
        if (!polygon) throw new Error(`no polygon ${polygonId} on this device`);
        this.putPolygon({
            ...polygon,
            rotation: radians(degrees),
            order: stamp,
            ...this.changedNow(polygon.createdAt),
        });
    }

    /**
     * As the web device does (toPolygonRecord, owner 2026-12-05): changed now, and created no later — a polygon
     * pulled from a device whose clock ran ahead was created after this device's "now".
     */
    private changedNow(createdAt: number): { createdAt: number; changedAt: number } {
        const changedAt = this.now();
        return { createdAt: Math.min(createdAt, changedAt), changedAt };
    }

    deletePolygon(polygonId: string): void {
        const polygon = this.polygons.get(polygonId);
        if (!polygon) throw new Error(`no polygon ${polygonId} on this device`);
        this.polygons.delete(polygonId);
        this.queue(`polygon:${polygonId}`, {
            op: 'polygon.remove',
            ...this.made(),
            polygonId,
            imageId: polygon.imageId,
        });
    }

    clearImage(imageId: string): void {
        for (const [id, polygon] of this.polygons) if (polygon.imageId === imageId) this.polygons.delete(id);
        this.queue(`image-clear:${imageId}`, { op: 'image.clear', ...this.made(), imageId });
    }

    // --- sync ----------------------------------------------------------------

    /** Push, then pull — what a device does on a refresh moment (FR-009). */
    async sync(): Promise<void> {
        await this.push();
        await this.pull();
    }

    async push(): Promise<void> {
        const entries = [...this.outbox.entries()];
        for (let start = 0; start < entries.length; start += PUSH_BATCH) {
            const batch = entries.slice(start, start + PUSH_BATCH);
            const res = await request(this.app.getHttpServer())
                .post(CHANGES)
                .set('Cookie', this.cookie)
                .send({ dataVersion: 1, sentAt: this.now(), changes: batch.map(([, change]) => change) });
            if (res.status !== 200) throw new Error(`push answered ${res.status}: ${JSON.stringify(res.body)}`);
            const result = pushResultSchema.parse(res.body.data);
            for (const [index, answer] of result.results.entries()) {
                const entry = batch[index];
                if (!entry || answer.outcome === 'over-quota') continue;
                this.outbox.delete(entry[0]);
                if (answer.outcome === 'superseded') this.superseded++;
                if (answer.record) this.apply(answer.record);
            }
        }
    }

    async pull(): Promise<void> {
        let hasMore = true;
        while (hasMore) {
            const res = await request(this.app.getHttpServer())
                .get(CHANGES)
                .query({ since: this.cursor, dataVersion: 1 })
                .set('Cookie', this.cookie);
            if (res.status !== 200) throw new Error(`pull answered ${res.status}: ${JSON.stringify(res.body)}`);
            const page = pullResultSchema.parse(res.body.data);
            for (const record of page.records) if (!this.outbox.has(keyOf(record))) this.apply(record);
            this.cursor = page.cursor;
            hasMore = page.hasMore;
        }
    }

    /** What the device shows, keyed for comparison. */
    data(): DeviceData {
        const polygons = Object.fromEntries([...this.polygons].sort(([a], [b]) => a.localeCompare(b)));
        const annotated = new Set(Object.values(polygons).map(p => p.imageId));
        return {
            phrases: Object.fromEntries([...this.phrases].sort(([a], [b]) => a.localeCompare(b))),
            polygons,
            images: Object.fromEntries(
                [...this.images].filter(([id]) => annotated.has(id)).sort(([a], [b]) => a.localeCompare(b)),
            ),
        };
    }

    private made(): { id: string; madeAt: number; baseCursor: number } {
        return { id: randomUUID(), madeAt: this.now(), baseCursor: this.cursor };
    }

    private putPolygon(polygon: PolygonRecord): void {
        this.polygons.set(polygon.id, polygon);
        const image = this.images.get(polygon.imageId) ?? { id: polygon.imageId, frameWidth: 800, frameHeight: 600 };
        this.queue(`polygon:${polygon.id}`, { op: 'polygon.put', ...this.made(), polygon, image });
    }

    /** The newest change of an item replaces an older one waiting for it (the later state wins whole). */
    private queue(key: string, change: WireChange): void {
        this.outbox.delete(key);
        this.outbox.set(key, change);
    }

    private apply(record: SyncRecord): void {
        switch (record.kind) {
            case 'phrase':
                if (record.removed) this.phrases.delete(record.key);
                else this.phrases.set(record.key, record.phrase);
                return;
            case 'image':
                this.images.set(record.key, record.image);
                return;
            case 'polygon':
                if (record.removed) this.polygons.delete(record.key);
                else this.polygons.set(record.key, record.polygon);
                return;
        }
    }
}

function keyOf(record: SyncRecord): string {
    switch (record.kind) {
        case 'phrase':
            return `phrase:${record.key}`;
        case 'image':
            return `image:${record.key}`;
        case 'polygon':
            return `polygon:${record.key}`;
    }
}

/** A rotation as the editor stores it: radians in (−π, π] (FR-026, owner 2026-12-04). */
export function radians(degrees: number): number {
    const turn = 2 * Math.PI;
    const angle = (degrees * Math.PI) / 180;
    const wrapped = angle - turn * Math.floor((angle + Math.PI) / turn);
    return wrapped <= -Math.PI ? wrapped + turn : wrapped;
}
