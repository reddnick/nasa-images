import { HttpStatus, StandardSchemaValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

import { AppException } from './common/errors/app.exception.js';
import { CommonErrorCode, type FieldIssue } from './common/errors/error-codes.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';
import { AppConfig } from './config/app.config.js';
import { sessionCookieName } from './modules/auth/index.js';

export const API_PREFIX = 'api/v1';
/** Swagger UI; the OpenAPI JSON is next to it on `/docs-json`. Outside the API prefix. */
export const DOCS_PATH = 'docs';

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
    // The per-source limits of auth/accounts FR-011 key on req.ip; behind a
    // proxy only the configured hops are trusted to say who the client is.
    app.set('trust proxy', config.trustProxyHops);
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
 * e2e suite.
 */
export function setupSwagger(app: NestExpressApplication): void {
    const config = app.get(AppConfig);
    const document = SwaggerModule.createDocument(
        app,
        new DocumentBuilder()
            .setTitle('NASA image search — accounts API')
            .setDescription('Accounts, sessions and (later) per-user sync. Envelope: `{ data }` / `{ error }`.')
            .setVersion('1')
            .addCookieAuth(sessionCookieName(config.isSessionCookieSecure))
            .build(),
    );
    SwaggerModule.setup(DOCS_PATH, app, document);
}
