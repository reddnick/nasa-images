import { randomUUID } from 'node:crypto';

import * as contracts from '@nasa-search/contracts';

import { MAX_POLYGON_VERTICES, PULL_DEFAULT_LIMIT, PULL_MAX_LIMIT, PUSH_MAX_CHANGES } from './sync.constants.js';
import { SyncErrorCode, SyncErrors } from './sync.errors.js';
import { pullQuerySchema, pushChangesSchema } from './sync.schemas.js';

function polygonPut(imageId: string): object {
    return {
        op: 'polygon.put',
        id: randomUUID(),
        madeAt: 1000,
        baseCursor: 0,
        polygon: {
            id: randomUUID(),
            imageId,
            vertices: [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 0, y: 10 },
            ],
            rotation: 0,
            colorIndex: 0,
            order: 0,
            createdAt: 900,
            changedAt: 900,
        },
        image: { id: imageId, frameWidth: 800, frameHeight: 600 },
    };
}

describe('sync request schemas', () => {
    it('T400: the wire limits are the contracts package’s, not copies', () => {
        expect(MAX_POLYGON_VERTICES).toBe(contracts.MAX_POLYGON_VERTICES);
        expect(PUSH_MAX_CHANGES).toBe(contracts.PUSH_MAX_CHANGES);
        expect(PULL_DEFAULT_LIMIT).toBe(contracts.PULL_DEFAULT_LIMIT);
        expect(PULL_MAX_LIMIT).toBe(contracts.PULL_MAX_LIMIT);
        expect(pushChangesSchema).toBe(contracts.pushChangesSchema);
        expect(pullQuerySchema).toBe(contracts.pullQuerySchema);
    });

    it('FR-026 (owner 2026-12-04, replaces T401\'s "any length"): an image id is 1–200 characters', () => {
        const parse = (imageId: string): boolean =>
            pushChangesSchema.safeParse({ dataVersion: 1, sentAt: 1000, changes: [polygonPut(imageId)] }).success;

        expect(parse('x'.repeat(200))).toBe(true);
        expect(parse('x'.repeat(201))).toBe(false);
    });

    it('FR-026: a pull query arrives as strings and leaves as numbers, with the default page size', () => {
        expect(pullQuerySchema.parse({ since: '0', dataVersion: '1' })).toEqual({
            since: 0,
            limit: PULL_DEFAULT_LIMIT,
            dataVersion: 1,
        });
    });
});

describe('SyncErrors', () => {
    it('FR-026: client-outdated is a 409 that names the server’s version', () => {
        const error = SyncErrors.clientOutdated(2);

        expect(error.getStatus()).toBe(409);
        expect(error.code).toBe(SyncErrorCode.ClientOutdated);
        expect(error.details).toEqual({ serverVersion: 2 });
    });

    it('FR-026: server-outdated and FR-009: cursor-ahead are 409s with stable codes', () => {
        expect(SyncErrors.serverOutdated().getStatus()).toBe(409);
        expect(SyncErrors.serverOutdated().code).toBe('sync.server-outdated');
        expect(SyncErrors.cursorAhead().getStatus()).toBe(409);
        expect(SyncErrors.cursorAhead().code).toBe('sync.cursor-ahead');
    });

    it('FR-026: a polygon moved to another image is a 422 naming the change', () => {
        const error = SyncErrors.polygonImageChanged(3);

        expect(error.getStatus()).toBe(422);
        expect(error.code).toBe('sync.polygon-image-changed');
        expect(error.details).toEqual([
            { path: 'changes.3.polygon.imageId', message: 'The polygon belongs to another image in this account.' },
        ]);
    });
});
