# apps/api — NestJS

NestJS 12 API. Listens on **:3000**, global prefix `api/v1`, Swagger on
`/docs` (not in production). Global rules are in the root `CLAUDE.md`. How to add a module step
by step: the `nest-module` skill. What changed in this Nest version (the
Nest CLI's own notes for agents): [`AGENTS.md`](AGENTS.md) — read it before
reaching for a library from memory.

**ESM project.** Relative imports end in `.js` (`'./recipe.service.js'`),
there is no `__dirname` (`import.meta.dirname`), and tests run on Vitest
(`vi.fn()`, not `jest.fn()`). Injected providers are **value** imports (DI
reads decorator metadata); `z.infer` types used in a decorated controller
signature are **`type`** imports (otherwise TS1272).

## Structure

```
src/
├── main.ts                    # calls configureApp(app), setupSwagger(app) and listens
├── app.setup.ts               # configureApp(): prefix, pipe, filter, interceptor; setupSwagger() — shared with e2e
├── app.module.ts              # config, logger, domain modules
├── config/                    # typed config (registerAs) + env schema — fail fast on bad env
├── common/
│   ├── filters/               # GlobalExceptionFilter → error envelope
│   ├── interceptors/          # ResponseInterceptor → { data } envelope
│   ├── openapi/               # shared Swagger decorators (@ApiDataResponse, @ApiValidationFailed)
│   └── errors/                # AppException, base error codes
└── modules/
    ├── health/                # GET /api/v1/health
    └── <domain>/
        ├── <domain>.module.ts
        ├── <domain>.controller.ts
        ├── <domain>.service.ts (+ .spec.ts)
        ├── <domain>.repository.ts
        ├── <domain>.entity.ts
        ├── <domain>.schemas.ts    # Zod schemas — the single source of request shapes
        ├── <domain>.errors.ts     # {Domain}ErrorCode
        ├── views/<name>.view.ts   # outbound shapes
        └── index.ts
test/
└── <domain>.e2e-spec.ts       # supertest against the real app module
```

## Layer chain

```
Controller → Service → Repository → Entity
```

- **Controller** has no logic: validates the request (`@Body({ schema })`), calls the service,
  maps the result to a View. Every route documents its responses in Swagger.
- **Service** holds the domain rules. Knows nothing about HTTP beyond
  throwing domain exceptions.
- **Repository** is the only place that touches storage. Returns Entities,
  never raw rows. Behind it the storage is swappable (in-memory → database)
  without touching the service — the choice of storage is an ADR.
- **Entity** is created only through `static from(row)`; constructor private.
- **View** (`static from(entity)`) is the outbound shape — never return an
  Entity from a controller (it leaks fields the client must not see).

## Naming

| Kind          | Pattern                                         | Example                    |
| ------------- | ----------------------------------------------- | -------------------------- |
| Zod schema    | `{action}{Name}Schema` in `<domain>.schemas.ts` | `createRecipeSchema`       |
| Input type    | `{Action}{Name}Input = z.infer<…>`              | `CreateRecipeInput`        |
| Outbound view | `{Name}View` with `static from(entity)`         | `RecipeView`               |
| Error codes   | `{Domain}ErrorCode` in `<domain>.errors.ts`     | `RecipeErrorCode.NotFound` |
| Error value   | `'<domain>.<kebab-reason>'`                     | `'recipe.not-found'`       |
| e2e test      | `test/<domain>.e2e-spec.ts`                     | `test/recipes.e2e-spec.ts` |

## Contract rules

- **Envelope.** Success: `{ "data": T }` (lists: `{ "data": T[], "meta": { page, limit, total } }`).
  Failure: `{ "error": { "code": "recipe.not-found", "message": "…", "details"?: … } }`.
  One shape across every endpoint — the global filter and interceptor own it.
- **Status codes.** `201` create, `200` read/update, `204` delete with no
  body, `404` unknown id, `409` conflict, `422` validation failure (with
  per-field `details`), `401`/`403` auth.
- **URLs** — derived, not invented: plural nouns for collections
  (`/recipes`, `/recipes/:id`), sub-resources for ownership
  (`/recipes/:id/ingredients`), one `PATCH` for partial update, no verbs in
  paths (`PUT /recipes/:id/favorite` + `DELETE`, not `/toggle-favorite`).
- **Pagination**: `?page=1&limit=20`, `limit` capped server-side.
- **Every route that validates input documents `422`**, every route with
  `:id` documents `404`, guarded routes document `401`.

## Rules that are easy to break by accident

- **`no-console` is an error.** Use Nest's `Logger` (`new Logger(Service.name)`).
- **Validation is native**: Nest 12 validates any Standard Schema (Zod 4)
  with `StandardSchemaValidationPipe` and `@Body({ schema })` /
  `@Query({ schema })` / `@Param('id', { schema })`, and `@nestjs/swagger`
  documents the same schemas. No `class-validator`, no `nestjs-zod` (it does
  not support Nest 12).
- **Env is validated at startup** with a Zod schema in `config/`; a missing
  variable stops the app with a readable message. Read config through
  `ConfigService`, never `process.env` outside `config/`.
- **Product rules are constants, limits are env.** "A recipe has at most 50
  ingredients" is a constant in the domain; "requests per minute" is env.
- **Never trust ids from the body** for ownership — the owner comes from the
  authenticated user.
- **Never leak internals in errors**: no stack traces, SQL, or library
  messages in the response; log them, return a code.

## Tests

- **Unit** (`*.spec.ts` next to the file): services on the real
  repositories over an in-memory libSQL database
  (`await openDatabase(':memory:')`) — every rule, every error code; fakes
  only for boundaries outside the database.
- **Database (ADR-0014)**: `@libsql/client` through `drizzle-orm/libsql` —
  every query is awaited. A write that must be atomic goes through
  `inTransaction(db, async tx => …)`, which also runs transactions one at a
  time. `:memory:` has a single connection that a transaction holds, so
  anything that runs requests side by side (every e2e app) uses a temporary
  file. `DATABASE_URL` is `file:…` locally, `libsql://…` (Turso) deployed,
  with `DATABASE_AUTH_TOKEN`.
- Runner: **Vitest** (`vitest.config.ts`, `vitest.config.e2e.ts`).
- **e2e** (`test/*.e2e-spec.ts`, supertest): every endpoint — happy path,
  validation (`422` and its `details`), not found, auth, and the envelope
  shape. Each test creates its own data; no order dependence.
- A bug found by QA becomes a failing e2e test **first**, then the fix.

## Commands

```bash
pnpm --filter api dev          # nest start --watch
pnpm --filter api test         # unit
pnpm --filter api test:e2e     # e2e
pnpm --filter api lint
pnpm --filter api typecheck    # tsc --noEmit
pnpm --filter api build
```
