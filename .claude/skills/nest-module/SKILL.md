---
name: nest-module
description: Step-by-step recipe and code patterns for a domain module in apps/api (NestJS 12, ESM) — Zod schemas validated natively via Standard Schema, entity, repository, service with domain errors, controller with Swagger, outbound views, Vitest e2e; plus the one-time app setup (envelope, exception filter, 422). Use when creating or changing anything under apps/api/src/.
---

# nest-module

Conventions are in `apps/api/CLAUDE.md`; this skill is the recipe. The
example domain is `recipe` — rename everything. The project is **ESM**:
relative imports end in `.js`.

## Order of work

1. `recipe.schemas.ts` — Zod schemas + inferred input types.
2. `recipe.errors.ts` — `RecipeErrorCode`.
3. `recipe.entity.ts`, `recipe.repository.ts`.
4. `recipe.service.ts` + `recipe.service.spec.ts` (fake repository).
5. `views/recipe.view.ts`.
6. `recipe.controller.ts`, `recipe.module.ts`, register in `AppModule`.
7. `test/recipes.e2e-spec.ts`.

## Schemas

```ts
// recipe.schemas.ts
import { z } from 'zod';

export const createRecipeSchema = z.object({
    title: z.string().trim().min(1).max(120),
    servings: z.int().min(1).max(50), // FR-003: at most 50 servings
});
export type CreateRecipeInput = z.infer<typeof createRecipeSchema>;

export const updateRecipeSchema = createRecipeSchema.partial();
export type UpdateRecipeInput = z.infer<typeof updateRecipeSchema>;

export const listRecipesQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListRecipesQuery = z.infer<typeof listRecipesQuerySchema>;
```

The schema is both the validator and the Swagger description — there are
no DTO classes to keep in sync. Limits that are product rules come from the
spec's FRs; cite the FR in a comment.

## Errors

```ts
// recipe.errors.ts
export const RecipeErrorCode = {
    NotFound: 'recipe.not-found',
    TitleTaken: 'recipe.title-taken',
} as const;
export type RecipeErrorCode = (typeof RecipeErrorCode)[keyof typeof RecipeErrorCode];
```

Thrown as `new AppException(HttpStatus.NOT_FOUND, RecipeErrorCode.NotFound, 'Recipe not found')`
(`common/errors/app.exception.ts`); the global filter turns it into
`{ error: { code, message } }`.

## Entity and repository

```ts
// recipe.entity.ts
export interface RecipeRow {
    id: string;
    title: string;
    servings: number;
    createdAt: Date;
}

export class RecipeEntity {
    private constructor(
        readonly id: string,
        readonly title: string,
        readonly servings: number,
        readonly createdAt: Date,
    ) {}

    static from(row: RecipeRow): RecipeEntity {
        return new RecipeEntity(row.id, row.title, row.servings, row.createdAt);
    }
}
```

```ts
// recipe.repository.ts — the only place that knows the storage
import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { RecipeEntity, RecipeRow } from './recipe.entity.js';
import { CreateRecipeInput } from './recipe.schemas.js';

@Injectable()
export class RecipeRepository {
    // In-memory: swapping it for a database does not touch the service.
    private readonly rows = new Map<string, RecipeRow>();

    create(input: CreateRecipeInput): Promise<RecipeEntity> {
        const row: RecipeRow = { id: randomUUID(), ...input, createdAt: new Date() };
        this.rows.set(row.id, row);
        return Promise.resolve(RecipeEntity.from(row));
    }

    findById(id: string): Promise<RecipeEntity | null> {
        const row = this.rows.get(id);
        return Promise.resolve(row ? RecipeEntity.from(row) : null);
    }
}
```

The repository returns promises even in memory, so the service does not
change when it becomes a database.

## Service

```ts
@Injectable()
export class RecipeService {
    constructor(private readonly recipes: RecipeRepository) {}

    create(input: CreateRecipeInput): Promise<RecipeEntity> {
        return this.recipes.create(input);
    }

    async get(id: string): Promise<RecipeEntity> {
        const recipe = await this.recipes.findById(id);
        if (!recipe) throw new AppException(HttpStatus.NOT_FOUND, RecipeErrorCode.NotFound, 'Recipe not found');
        return recipe;
    }
}
```

**Imports and decorator metadata** (ESM + `isolatedModules` +
`emitDecoratorMetadata`):

- Providers injected through a constructor — **value** imports
  (`import { RecipeRepository }`), never `import type`: Nest resolves them
  from the emitted metadata, and a type import breaks DI at runtime.
- Pure types in a decorated signature (`z.infer` inputs in a controller
  method) — **type** imports (`import { type CreateRecipeInput }`), or `tsc`
  fails with TS1272.

## Controller and view

```ts
// recipe.controller.ts
import { createRecipeSchema, type CreateRecipeInput } from './recipe.schemas.js'; // `type` is required, see above
import { RecipeService } from './recipe.service.js';
import { RecipeView } from './views/recipe.view.js';

@ApiTags('recipes')
@Controller('recipes')
export class RecipeController {
    constructor(private readonly recipeService: RecipeService) {}

    @Post()
    @HttpCode(HttpStatus.CREATED)
    @ApiCreatedResponse({ type: RecipeView })
    @ApiUnprocessableEntityResponse({ description: 'The body fails the schema.' })
    async create(@Body({ schema: createRecipeSchema }) body: CreateRecipeInput): Promise<RecipeView> {
        return RecipeView.from(await this.recipeService.create(body));
    }

    @Get(':id')
    @ApiOkResponse({ type: RecipeView })
    @ApiNotFoundResponse({ description: 'No recipe with this id.' })
    async get(@Param('id', { schema: z.uuid() }) id: string): Promise<RecipeView> {
        return RecipeView.from(await this.recipeService.get(id));
    }
}
```

```ts
// views/recipe.view.ts
export class RecipeView {
    @ApiProperty({ format: 'uuid' }) readonly id: string;
    @ApiProperty() readonly title: string;
    @ApiProperty() readonly servings: number;
    @ApiProperty() readonly createdAt: string;

    private constructor(entity: RecipeEntity) {
        this.id = entity.id;
        this.title = entity.title;
        this.servings = entity.servings;
        this.createdAt = entity.createdAt.toISOString();
    }

    static from(entity: RecipeEntity): RecipeView {
        return new RecipeView(entity);
    }
}
```

## One-time app setup (first module only)

`src/app.setup.ts` holds everything `main.ts` applies to the app, so e2e
tests run exactly the same app:

```ts
export function configureApp(app: INestApplication): void {
    app.setGlobalPrefix('api/v1');
    app.enableShutdownHooks();
    app.useGlobalPipes(
        new StandardSchemaValidationPipe({
            exceptionFactory: issues =>
                new AppException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    'validation.failed',
                    'The request is not valid.',
                    issues.map(issue => ({
                        path: (issue.path ?? []).map(p => String(typeof p === 'object' ? p.key : p)).join('.'),
                        message: issue.message,
                    })),
                ),
        }),
    );
    app.useGlobalFilters(new GlobalExceptionFilter());
    app.useGlobalInterceptors(new ResponseInterceptor());
}
```

- `AppException extends HttpException` — carries `code` and optional
  `details`.
- `GlobalExceptionFilter` (`@Catch()`): `AppException` → its status and
  `{ error: { code, message, details? } }`; other `HttpException` → its
  status with a generic code (`http.not-found`…); anything else →
  `500 internal.error`, logged with the stack through `Logger`, never
  returned.
- `ResponseInterceptor` wraps every body in `{ data }` (skip `204`).
- Swagger in `main.ts` only (not in tests): `DocumentBuilder` →
  `SwaggerModule.createDocument` → `SwaggerModule.setup('docs', app, doc)`;
  check in `/docs` that the Zod schemas show up as request bodies.
- `config/env.schema.ts` — Zod schema of env; `ConfigModule.forRoot({ isGlobal: true, validate: env => envSchema.parse(env) })`.
- `modules/health/` — `GET /api/v1/health` → `{ data: { status: 'ok' } }`.

## e2e test shape (Vitest, globals on)

```ts
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

describe('Recipes (e2e)', () => {
    let app: INestApplication;

    beforeAll(async () => {
        const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
        app = moduleRef.createNestApplication();
        configureApp(app);
        await app.init();
    });
    afterAll(() => app.close());

    it('FR-001: creates a recipe', async () => {
        const res = await request(app.getHttpServer()).post('/api/v1/recipes').send({ title: 'Soup', servings: 2 });
        expect(res.status).toBe(201);
        expect(res.body.data).toMatchObject({ title: 'Soup', servings: 2 });
    });

    it('FR-002: rejects an empty title with 422', async () => {
        const res = await request(app.getHttpServer()).post('/api/v1/recipes').send({ title: ' ', servings: 2 });
        expect(res.status).toBe(422);
        expect(res.body.error.code).toBe('validation.failed');
        expect(res.body.error.details[0].path).toBe('title');
    });

    it('returns 404 with a stable code for an unknown id', async () => {
        const res = await request(app.getHttpServer()).get(`/api/v1/recipes/${crypto.randomUUID()}`);
        expect(res.status).toBe(404);
        expect(res.body.error.code).toBe('recipe.not-found');
    });
});
```

## Checklist before ticking

- [ ] relative imports end in `.js`; providers are value imports, `z.infer` types in controllers are `type` imports
- [ ] controller has no logic; returns Views, never Entities
- [ ] every body/query/param validated by a schema; 422 and 404 documented
- [ ] every error is an `AppException` with a `{Domain}ErrorCode`
- [ ] unit tests for service rules, e2e for each endpoint incl. errors
- [ ] no `console.*`, no `process.env` outside `config/`
