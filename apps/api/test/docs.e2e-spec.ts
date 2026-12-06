import request from 'supertest';

import { createTestApp, type TestApp } from './support/test-app.js';

interface Schema {
    readonly type?: string;
    readonly properties?: Record<string, Schema>;
    readonly items?: Schema;
}

interface Operation {
    readonly responses?: Record<string, { readonly content?: Record<string, { readonly schema?: Schema }> }>;
    readonly security?: ReadonlyArray<Record<string, unknown>>;
    readonly requestBody?: { readonly content?: Record<string, { readonly schema?: Schema }> };
    readonly parameters?: ReadonlyArray<{
        readonly name: string;
        readonly in: string;
        readonly required?: boolean;
        readonly schema?: Record<string, unknown>;
    }>;
}

interface OpenApiDocument {
    readonly openapi: string;
    readonly info: { readonly title: string };
    readonly paths: Record<string, Record<string, Operation>>;
    readonly components?: {
        readonly securitySchemes?: Record<string, { readonly type: string; readonly in?: string }>;
    };
}

/** Every route of the API, as the plans' «API contract» sections list them. A new route must be added here. */
const ROUTES = [
    'GET /api/v1/health',
    'POST /api/v1/accounts',
    'GET /api/v1/accounts/me',
    'DELETE /api/v1/accounts/me',
    'PUT /api/v1/accounts/me/password',
    'POST /api/v1/sessions',
    'DELETE /api/v1/sessions/current',
    'DELETE /api/v1/sessions/others',
    'POST /api/v1/sync/changes',
    'GET /api/v1/sync/changes',
    'GET /api/v1/image-assets/{nasaId}/{fileName}',
];

/** The routes behind the session guard: they need the cookie and answer 401 without it. */
const SESSION_ROUTES = [
    'GET /api/v1/accounts/me',
    'DELETE /api/v1/accounts/me',
    'PUT /api/v1/accounts/me/password',
    'DELETE /api/v1/sessions/others',
    'POST /api/v1/sync/changes',
    'GET /api/v1/sync/changes',
];

const API_CSP = "default-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'";
/** Swagger UI loads its scripts from `/docs`, styles itself inline and draws icons from data: URIs. */
const DOCS_CSP =
    "default-src 'self';script-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' data:;" +
    "font-src 'self' data:;connect-src 'self';object-src 'none';base-uri 'none';form-action 'none';frame-ancestors 'none'";

/** The error codes a documented response lists in `error.code`'s enum. */
function errorCodes(operation: Operation, status: string): unknown {
    const response = operation.responses?.[status] as
        | {
              content?: Record<
                  string,
                  { schema?: { properties?: { error?: { properties?: { code?: { enum?: unknown } } } } } }
              >;
          }
        | undefined;
    return response?.content?.['application/json']?.schema?.properties?.error?.properties?.code?.enum;
}

function operations(doc: OpenApiDocument): Map<string, Operation> {
    const all = new Map<string, Operation>();
    for (const [path, byMethod] of Object.entries(doc.paths)) {
        for (const [method, operation] of Object.entries(byMethod))
            all.set(`${method.toUpperCase()} ${path}`, operation);
    }
    return all;
}

describe('API docs (e2e)', () => {
    let t: TestApp;
    let doc: OpenApiDocument;

    beforeAll(async () => {
        t = await createTestApp({ withDocs: true });
        const res = await request(t.app.getHttpServer()).get('/docs-json');
        expect(res.status).toBe(200);
        doc = res.body as OpenApiDocument;
    });
    afterAll(() => t.close());

    it('GET /docs serves the Swagger UI page', async () => {
        const res = await request(t.app.getHttpServer()).get('/docs');

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toMatch(/text\/html/);
        expect(res.text).toContain('swagger-ui');
    });

    it('security review: the Swagger UI page and its assets get a CSP relaxed only for inline styles and data: images', async () => {
        const server = t.app.getHttpServer();
        for (const path of ['/docs', '/docs/swagger-ui-init.js', '/docs/swagger-ui.css']) {
            const res = await request(server).get(path);

            expect(res.status, path).toBe(200);
            expect(res.headers['x-content-type-options'], path).toBe('nosniff');
            expect(res.headers['content-security-policy'], path).toBe(DOCS_CSP);
        }
    });

    it('security review: with Swagger mounted, the API routes and the OpenAPI JSON keep the strict CSP', async () => {
        const server = t.app.getHttpServer();
        for (const path of ['/api/v1/health', '/api/v1/nothing-here', '/docs-json', '/docs-yaml']) {
            const res = await request(server).get(path);

            expect(res.headers['content-security-policy'], path).toBe(API_CSP);
        }
    });

    it('GET /docs-json is an OpenAPI 3 document that lists exactly the routes the app serves', () => {
        expect(doc.openapi).toMatch(/^3\./);
        expect(doc.info.title).toBeTruthy();
        expect([...operations(doc).keys()].sort()).toEqual([...ROUTES].sort());
    });

    it('QA login CSRF: every route with a body documents 415 http.unsupported-media-type', () => {
        for (const [route, operation] of operations(doc)) {
            if (operation.requestBody === undefined) continue;
            expect(errorCodes(operation, '415'), `${route} has a body but no 415`).toEqual([
                'http.unsupported-media-type',
            ]);
        }
    });

    it('QA 2026-12-04: every route with a body documents the 400 http.bad-request of malformed JSON', () => {
        for (const [route, operation] of operations(doc)) {
            if (operation.requestBody === undefined) continue;
            expect(errorCodes(operation, '400'), `${route} has a body but no 400`).toEqual(['http.bad-request']);
        }
    });

    it('FR-011 (changed 2026-12-04): every route documents the 429 of the general throttle', () => {
        for (const [route, operation] of operations(doc)) {
            expect(errorCodes(operation, '429'), `${route} has no throttle 429`).toEqual(
                expect.arrayContaining(['http.too-many-requests']),
            );
        }
    });

    it('every route documents its success response, and every route with a body documents 422', () => {
        for (const [route, operation] of operations(doc)) {
            const codes = Object.keys(operation.responses ?? {});
            expect(
                codes.some(code => code.startsWith('2')),
                `${route} has no 2xx response`,
            ).toBe(true);
            if (operation.requestBody !== undefined) expect(codes, `${route} has a body but no 422`).toContain('422');
        }
    });

    it('the session routes declare the session cookie and their 401', () => {
        const schemes = doc.components?.securitySchemes ?? {};
        const cookie = Object.entries(schemes).find(([, scheme]) => scheme.type === 'apiKey' && scheme.in === 'cookie');
        expect(cookie, 'no cookie security scheme').toBeDefined();
        const all = operations(doc);
        for (const route of SESSION_ROUTES) {
            const operation = all.get(route);
            expect(Object.keys(operation?.responses ?? {}), `${route} has no 401`).toContain('401');
            expect(
                operation?.security?.some(entry => cookie !== undefined && cookie[0] in entry),
                `${route} has no cookie`,
            ).toBe(true);
        }
    });
});

describe('API docs of sync (e2e)', () => {
    let t: TestApp;
    let all: Map<string, Operation>;

    beforeAll(async () => {
        t = await createTestApp({ withDocs: true });
        const res = await request(t.app.getHttpServer()).get('/docs-json');
        all = operations(res.body as OpenApiDocument);
    });
    afterAll(() => t.close());

    function dataOf(operation: Operation | undefined): Schema | undefined {
        return operation?.responses?.['200']?.content?.['application/json']?.schema?.properties?.['data'];
    }

    it('sync plan § Swagger: the push documents the shared body schema and its answer', () => {
        const push = all.get('POST /api/v1/sync/changes');

        const body = push?.requestBody?.content?.['application/json']?.schema;
        expect(Object.keys(body?.properties ?? {})).toEqual(['dataVersion', 'sentAt', 'changes']);
        expect(Object.keys(dataOf(push)?.properties ?? {})).toEqual([
            'results',
            'trimmed',
            'quota',
            'serverTime',
            'dataVersion',
        ]);
        // 429: the push rate limit (security review of the API half, 2026-12-04).
        expect(Object.keys(push?.responses ?? {}).sort()).toEqual([
            '200',
            '400',
            '401',
            '409',
            '413',
            '415',
            '422',
            '429',
        ]);
        expect(JSON.stringify(push?.responses?.['429'])).toContain('sync.too-many-pushes');
    });

    it('sync plan § Swagger: the pull documents its query and its answer', () => {
        const pull = all.get('GET /api/v1/sync/changes');

        expect(pull?.parameters?.filter(p => p.in === 'query').map(p => p.name)).toEqual([
            'since',
            'limit',
            'dataVersion',
        ]);
        expect(Object.keys(dataOf(pull)?.properties ?? {})).toEqual([
            'records',
            'cursor',
            'hasMore',
            'quota',
            'serverTime',
            'dataVersion',
        ]);
        // a GET has no body, so no 400 or 415; the general throttle's 429 is on every route
        expect(Object.keys(pull?.responses ?? {}).sort()).toEqual(['200', '401', '409', '422', '429']);
    });

    it('QA 2026-12-04 CONTRACT-DRIFT: the pull documents the bounds of its numbers and the default page size', () => {
        const pull = all.get('GET /api/v1/sync/changes');
        const query = new Map((pull?.parameters ?? []).filter(p => p.in === 'query').map(p => [p.name, p.schema]));

        // The values travel as digits in the query string; their bounds are those of the number they carry.
        expect(query.get('limit')).toMatchObject({ type: 'string', minimum: 1, maximum: 1000, default: '500' });
        expect(query.get('since')).toMatchObject({ type: 'string', minimum: 0 });
        expect(query.get('dataVersion')).toMatchObject({ type: 'string', minimum: 1 });
        expect(pull?.parameters?.find(p => p.name === 'limit')?.required).not.toBe(true);
    });
});

describe('API docs in production (e2e)', () => {
    let t: TestApp;

    beforeAll(async () => {
        t = await createTestApp({ withDocs: true, asProduction: true });
    });
    afterAll(() => t.close());

    it('security review: with NODE_ENV=production, setupSwagger mounts neither the UI nor the OpenAPI document', async () => {
        const server = t.app.getHttpServer();
        for (const path of ['/docs', '/docs/', '/docs/swagger-ui-init.js', '/docs-json', '/docs-yaml']) {
            const res = await request(server).get(path);

            expect(res.status, path).toBe(404);
            expect(res.headers['content-security-policy'], path).not.toContain('unsafe-inline');
        }
    });

    it('security review: the API itself still answers, with the strict CSP', async () => {
        const res = await request(t.app.getHttpServer()).get('/api/v1/health');

        expect(res.status).toBe(200);
        expect(res.headers['content-security-policy']).toBe(API_CSP);
    });
});
