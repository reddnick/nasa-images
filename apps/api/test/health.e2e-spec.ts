import request from 'supertest';

import { createTestApp, type TestApp } from './support/test-app.js';

describe('Health (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp();
    });
    afterAll(() => t.close());

    it('GET /api/v1/health answers ok in the data envelope once the database answers', async () => {
        const res = await request(t.app.getHttpServer()).get('/api/v1/health');

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ data: { status: 'ok' } });
    });
});
