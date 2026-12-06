import { HttpStatus, type NestApplicationOptions, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import helmet, { type HelmetOptions } from 'helmet';

import { Clock } from './common/clock/clock.js';
import { AppException } from './common/errors/app.exception.js';
import { CommonErrorCode, type FieldIssue } from './common/errors/error-codes.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { clientIpFromEdge } from './common/http/client-ip.js';
import { jsonOnlyBodies } from './common/http/json-only.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import { withThrottleResponses } from './common/openapi/api-responses.decorators.js';
import { zodMiniSchemaConverter } from './common/openapi/standard-schema.converter.js';
import { RequestThrottle } from './common/throttle/request-throttle.js';
import { AppConfig } from './config/app.config.js';
import { sessionCookieName } from './modules/auth/index.js';

export const API_PREFIX = 'api/v1';

/**
 * Every route reads JSON bodies up to this size: a full sync push of 100
 * polygons × 50 vertices is about 250 kB (sync plan § Configuration); the
 * auth routes' bodies stay small by their schemas. Larger → 413.
 */
export const JSON_BODY_LIMIT = '512kb';

/**
 * Options for creating the app (`main.ts` and every e2e suite): Nest's own
 * body parsers are off — they would add a form-encoded one — and
 * `configureApp` installs the JSON parser alone (QA 2026-12-04, login CSRF).
 */
export const APP_OPTIONS: NestApplicationOptions = { bodyParser: false };
/** Swagger UI; the OpenAPI JSON is next to it on `/docs-json`. Outside the API prefix. */
export const DOCS_PATH = 'docs';

/**
 * Swagger is a development aid: in production it would publish the whole
 * contract to anyone, so it is not mounted at all.
 */
export function isSwaggerEnabled(config: AppConfig): boolean {
    return config.nodeEnv !== 'production';
}

/**
 * The API answers JSON only, so a response may load, frame, submit or embed
 * nothing at all.
 */
const API_CSP: HelmetOptions['contentSecurityPolicy'] = {
    useDefaults: false,
    directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
    },
};

/**
 * Swagger UI on `/docs` loads its scripts and styles from `/docs`, adds an
 * inline `<style>` and inline style attributes, and draws its icons from
 * data: URIs; "Try it out" calls the API on the same origin. Its scripts are
 * all files, so no inline script is allowed.
 */
const DOCS_CSP: HelmetOptions['contentSecurityPolicy'] = {
    useDefaults: false,
    directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
    },
};

/**
 * helmet's headers with the given CSP. HSTS: a year, as the Secure `__Host-`
 * session cookie already requires HTTPS; browsers ignore it over plain HTTP,
 * so local runs are unaffected. No `includeSubDomains` or `preload` — the
 * API does not own the other hosts of whatever domain it is deployed on.
 */
function helmetWith(contentSecurityPolicy: HelmetOptions['contentSecurityPolicy']): RequestHandler {
    return helmet({
        contentSecurityPolicy,
        strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: false },
        xFrameOptions: { action: 'deny' },
    });
}

/** The Swagger UI page and its assets — not `/docs-json`, which is JSON like the API. */
function isDocsUiPath(path: string): boolean {
    return path === `/${DOCS_PATH}` || path.startsWith(`/${DOCS_PATH}/`);
}

/**
 * helmet with the strict CSP everywhere except the Swagger UI pages — and
 * everywhere without exception when Swagger is not mounted.
 */
function securityHeaders(hasDocs: boolean): RequestHandler {
    const forApi = helmetWith(API_CSP);
    const forDocs = helmetWith(DOCS_CSP);
    return (req, res, next) => {
        const headers = hasDocs && isDocsUiPath(req.path) ? forDocs : forApi;
        headers(req, res, next);
    };
}

interface SchemaIssue {
    readonly message: string;
    readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
}

/** `["password"]` → `"password"`, `["items", 0, "name"]` → `"items.0.name"`. */
export function toFieldIssue(issue: SchemaIssue): FieldIssue {
    const path = (issue.path ?? []).map(segment => String(typeof segment === 'object' ? segment.key : segment));
    return { path: path.join('.'), message: issue.message };
}

/**
 * Everything `main.ts` applies to the app, shared with every e2e suite so the
 * tests run exactly the app that ships.
 */
export function configureApp(app: NestExpressApplication): void {
    const config = app.get(AppConfig);

    app.disable('x-powered-by');
    app.use(securityHeaders(isSwaggerEnabled(config)));
    // The per-source limits of auth/accounts FR-011 key on req.ip; behind a
    // proxy only the configured hops are trusted to say who the client is.
    app.set('trust proxy', config.trustProxyHops);
    // Behind Netlify (→ Render), the visitor's address in Netlify's header is req.ip for every limit below —
    // on requests Netlify signed only (CLIENT_IP_HEADER + EDGE_SIGNATURE_SECRET, review of chore/deploy).
    const { clientIpHeader, edgeSignatureSecret } = config;
    if (clientIpHeader !== undefined && edgeSignatureSecret !== undefined) {
        app.use(
            clientIpFromEdge({
                header: clientIpHeader,
                secret: edgeSignatureSecret,
                clock: app.get(Clock),
                // Render's health check calls the API directly.
                isQuiet: req => req.path === `/${API_PREFIX}/health`,
            }),
        );
    }
    app.enableCors({
        origin: [...config.corsOrigins],
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE'],
        allowedHeaders: ['Content-Type'],
        maxAge: 600,
    });
    // Account responses must never be cached by a browser or a proxy.
    app.use((_req: Request, res: Response, next: NextFunction) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });
    // One throttle for every route, per source IP (FR-011, changed 2026-12-04), before any parsing.
    app.use(new RequestThrottle(config.apiRequestsPerMinute, app.get(Clock)).handler());
    // JSON bodies only, refused with 415 otherwise; up to JSON_BODY_LIMIT (a full sync push), larger → 413.
    // `strict: false` parses any JSON value, so `null` or `123` reach the schema and get 422 like
    // `[]` does; only unparseable JSON is a 400 (QA re-test 2026-12-04).
    app.use(jsonOnlyBodies());
    app.useBodyParser('json', { limit: JSON_BODY_LIMIT, strict: false });
    app.setGlobalPrefix(API_PREFIX);
    app.enableShutdownHooks();
    app.useGlobalPipes(
        new StandardSchemaValidationPipe({
            exceptionFactory: issues =>
                new AppException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    CommonErrorCode.ValidationFailed,
                    'The request is not valid.',
                    { details: issues.map(toFieldIssue) },
                ),
        }),
    );
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
}

/**
 * Swagger UI on `/docs` and the OpenAPI document on `/docs-json`, built from
 * the controllers' decorators. Call before `init()` / `listen()`, or the
 * routes land behind Nest's not-found handler. Used by `main.ts` and the docs
 * e2e suite. Mounts nothing when `NODE_ENV=production`.
 */
export function setupSwagger(app: NestExpressApplication): void {
    const config = app.get(AppConfig);
    if (!isSwaggerEnabled(config)) return;
    const document = withThrottleResponses(
        SwaggerModule.createDocument(
            app,
            new DocumentBuilder()
                .setTitle('NASA image search — accounts and sync API')
                .setDescription('Accounts, sessions and per-user sync. Envelope: `{ data }` / `{ error }`.')
                .setVersion('1')
                .addCookieAuth(sessionCookieName(config.isSessionCookieSecure))
                .build(),
            { standardSchemaConverter: zodMiniSchemaConverter },
        ),
    );
    SwaggerModule.setup(DOCS_PATH, app, document);
}
