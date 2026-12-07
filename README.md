# NASA Image Search

A reference application for searching the
[NASA Image and Video Library](https://images.nasa.gov): results appear as
you type, tens of thousands of them scroll in a virtual list, and any image
opens in an editor where you draw, move and rotate polygons over it. An
optional account keeps your query history and polygons in step across
devices, and after one visit the app starts and searches its saved results
offline. The front end is Angular 22 with NgRx; the back end is NestJS 12
with libSQL (SQLite locally, Turso in production). Every feature is specified, planned and tested before it is
built — the specs in [`docs/specs/`](docs/specs/README.md) are the source of
truth for what the app does.

- [Features](#features)
- [Architecture](#architecture)
- [Getting started](#getting-started)
- [Testing and quality](#testing-and-quality)
- [Performance](#performance)
- [Project workflow](#project-workflow)

## Features

| Feature                                                                                                      | What it does                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Typeahead search** — [`search/typeahead-results`](docs/specs/search/typeahead-results/spec.md)             | Searches as you type, no button: a 300 ms pause, a newer phrase cancels the older request, cached and retried responses. Results load in batches of 50 into a virtual list, the next batch 40 rows before the end, up to the library's 10 000-result cap. Loading, error, empty and "too short" states; full keyboard and screen-reader support. A row opens the image in a dialog. |
| **Query history** — [`search/query-history`](docs/specs/search/query-history/spec.md)                        | Remembers only searches that returned results (a phrase that just extends the previous one replaces it). Suggests past phrases while you type with word breakdown — every typed word may prefix any word of a phrase, in any order ("ro ma" finds "mars rover"). 100 entries, survives reloads, can be cleaned.                                                                     |
| **Polygon editor** — [`annotations/polygon-editor`](docs/specs/annotations/polygon-editor/spec.md)           | Draw polygons on the opened image, drag them, rotate them around their centre, select and delete; mouse, touch and keyboard. Coordinates are image pixels, so polygons keep their place and ratio when the window or image resizes. Polygons are kept per image and are back when the dialog reopens.                                                                               |
| **Images with polygons** — [`annotations/annotated-images`](docs/specs/annotations/annotated-images/spec.md) | A button next to the search field opens a list of every image that has polygons — newest change first, with its thumbnail, title and polygon count — and one activation opens the image in the editor, whether or not it is in the current results. Works offline for saved images and lists images annotated on other devices.                                                     |
| **Accounts** — [`auth/accounts`](docs/specs/auth/accounts/spec.md)                                           | Optional email-and-password accounts: sign up (accepting the privacy policy), sign in and out, sign out of other devices, change the password, delete the account. Attempt limits, no account enumeration, no email is ever sent. The app stays fully usable without an account.                                                                                                    |
| **Sync across devices** — [`sync/user-data`](docs/specs/sync/user-data/spec.md)                              | When signed in, query history and polygons follow the user to other devices. Changes made offline wait in a queue and are sent when the connection returns; conflicts resolve per item by the later change; signing in merges what the device already holds into the account.                                                                                                       |
| **Prerendered first page** — [`platform/prerender`](docs/specs/platform/prerender/spec.md)                   | `/`, `/search` and `/privacy` are built ahead of time and hydrated in the browser, so the first page paints after one round trip, without showing anyone's personal data, and text typed before the app takes over is kept.                                                                                                                                                         |
| **Offline and fast repeat visits** — [`platform/pwa`](docs/specs/platform/pwa/spec.md)                       | After one complete visit the app starts from the device, with or without a connection. Results of recent searches, their thumbnails and opened images are saved on the device, so past searches and their polygons work offline. A "New version available" bar offers the update; the footer shows the running version.                                                             |

Also on `main`: a "Page not found" view for unknown addresses
(typeahead-results FR-028), a privacy policy page, and the performance work
measured in [Performance](#performance). The PWA spec stays `Approved` until
the manual browser matrix (task T698) is done; everything else in it is built
and tested.

## Architecture

### Repository layout

```
.
├── apps/
│   ├── web/                   # Angular 22 app (standalone, zoneless, signals, NgRx)
│   └── api/                   # NestJS 12 API (ESM): accounts, sessions, sync
├── packages/
│   └── contracts/             # @nasa-search/contracts — Zod schemas shared by web and api
├── docs/                      # specs, plans, tasks, ADRs, templates
├── handoff/                   # the journal's long lists: decisions.md, deviations.md, done.md
├── scripts/
│   ├── bootstrap.sh           # one-off: scaffolded apps/web and apps/api from the starter kit
│   └── build-common-passwords.mjs  # regenerates the API's common-password list
├── .claude/
│   ├── commands/              # /new-spec, /new-plan, /new-tasks, /new-adr, /implement, /verify, /review, /qa
│   ├── skills/                # writing guides: spec, plan, ADR, Angular feature, Nest module, tests, docs audit
│   ├── agents/                # reviewers (TypeScript, silent failures, security), TDD guide, QA tester
│   ├── hooks/                 # Prettier on every edit, big-file guard, QA black-box guard
│   └── settings.json
├── .github/
│   ├── workflows/ci.yml       # CI: pnpm install --frozen-lockfile, then pnpm verify
│   └── pull_request_template.md
├── HANDOFF.md                 # work journal: now, known issues, environment traps
├── CLAUDE.md                  # repository rules (plus one per app and one for docs/)
├── package.json               # root scripts (dev, lint, test, verify…), git hooks, lint-staged
├── pnpm-workspace.yaml        # workspaces: apps/*, packages/*
├── eslint.config.mjs          # flat config, incl. the import zones between domains
├── commitlint.config.mjs      # Conventional Commits
├── .prettierrc                # formatting (with the Tailwind class sorter)
└── .nvmrc                     # Node version
```

A pnpm workspace. Code is grouped by business domain, never by technical
type at the top level: `features/<domain>/` in the web app
(`search`, `annotations`, `account`, `sync`) and `modules/<domain>/` in the
API (`auth`, `sync`, `health`). Each domain exposes one `index.ts`; other
domains import only from it, and ESLint import zones enforce that.

### Folder structure

#### `apps/web`

```
apps/web/
├── src/
│   ├── main.ts                # browser entry
│   ├── main.server.ts         # server entry, used only by the build to prerender pages
│   ├── index.html             # shell + inline start-up script (load watchdog, stale-page reload)
│   ├── styles.scss            # Angular Material 3 theme (Aura-like overrides)
│   ├── styles.css             # Tailwind entry and @theme tokens mapped onto the Material theme
│   ├── styles/                # generated theme palettes
│   ├── environments/          # NASA and account API base URLs (nothing secret)
│   └── app/
│       ├── app.config.ts      # providers: router, hydration, HTTP + interceptors, root store, account state
│       ├── app.config.server.ts   # server-only providers for prerender (no network, no session check)
│       ├── app.routes.ts      # top-level lazy routes
│       ├── app.routes.server.ts   # which addresses are prebuilt (/, /search, /privacy)
│       ├── app.component.ts   # shell: header, account area, sync indicator, router outlet
│       ├── core/              # app-wide singletons, imported once
│       │   ├── config/        # InjectionTokens: API base URLs, search/history/annotations/sync limits
│       │   ├── http/          # interceptors: retry, cache (LRU), session, error, no-network (prerender)
│       │   ├── auth/          # session events, sign-out checks, gate for the device's copy
│       │   ├── lifecycle/     # page leave/return/visible, online, idle, takeover after hydration
│       │   ├── storage/       # safe localStorage wrapper
│       │   ├── store/         # NgRx devtools setup (passwords redacted)
│       │   ├── error/         # AppError type, server render error handler
│       │   ├── logging/       # app logger
│       │   ├── validation/    # hand checks for the few shapes in the initial bundle
│       │   └── id/            # id generator
│       ├── shared/            # reusable, domain-free
│       │   ├── ui/            # async-state, confirm dialog, lazy dialog loader
│       │   └── directives/    # preconnect on focus
│       └── features/          # one folder per business domain
│           ├── search/        # typeahead, virtual result list, query history, page not found
│           │   ├── data/      # nasa-images.api.ts, *.schemas.ts, *.mapper.ts, *.models.ts, suggest.ts, history storage
│           │   ├── state/     # NgRx: search.* and history.* actions, reducer, selectors, effects
│           │   ├── pages/     # search/, not-found/ — routed containers (*.page.ts)
│           │   ├── components/    # search-box, suggestion, result-list, result-row, list-tail
│           │   ├── search.routes.ts   # lazy routes, loadComponent only
│           │   ├── history.providers.ts   # history state and effects for the shared parent route
│           │   └── index.ts   # the domain's public API
│           ├── annotations/   # polygon editor (dialog, canvas, toolbar, geometry, storage) and the
│           │                  # "Images with polygons" control and panel
│           ├── account/       # sign-up, sign-in, account and privacy pages; guards; account menu
│           ├── sync/          # outbox, leader tab, push/pull, combine on sign-in, sync indicator
│           └── platform/      # PWA: update bar, offline indicator, app version, worker health
├── scripts/                   # build steps: first-page preloads, prebuilt-page checks (+ node:test specs)
├── e2e/                       # Playwright
│   ├── *.e2e-spec.ts          # browser journeys per feature (NASA and account API mocked)
│   ├── fixtures/              # mocks for NASA, the account API and sync; the shared test fixture
│   ├── live/                  # journeys against the real API
│   ├── prebuilt/              # the built pages: no personal data, no-script view, takeover, a11y
│   └── perf/                  # measurements + serve-dist.mts (serves the build like a CDN)
├── public/                    # static files copied as is
├── angular.json               # build (static prerender), budgets, dev server with proxy
├── proxy.conf.mjs             # dev server: /api → the API (API_PROXY_TARGET, default :3000)
├── playwright.config.ts       # e2e on ng serve, APIs mocked
├── playwright.live.config.ts      # real API on :3100 + ng serve
├── playwright.prebuilt.config.ts  # the production build on :4401
├── playwright.first-page.config.ts    # first page and takeover on a throttled phone, :4400
└── playwright.perf.config.ts  # frame-time and latency measurements
```

Every domain follows the same inner layout as `search/`: `data/` (API
client, schemas, mappers, models, pure logic), `state/` (NgRx actions,
reducer, selectors, effects), `pages/` and `components/` where it has UI,
and an `index.ts`. Unit tests sit next to each file as `*.spec.ts`.

#### `apps/api`

```
apps/api/
├── src/
│   ├── main.ts                # bootstrap: configure, Swagger, listen
│   ├── app.setup.ts           # prefix /api/v1, validation, envelope, helmet, CORS, throttle, Swagger
│   ├── app.module.ts          # config, database and domain modules
│   ├── config/                # env.schema.ts (Zod, fail fast) and the typed AppConfig
│   ├── database/              # SQLite connection and migration runner
│   ├── common/
│   │   ├── filters/           # global exception filter → { error: { code, message } }
│   │   ├── interceptors/      # response interceptor → { data }
│   │   ├── errors/            # AppException, base error codes
│   │   ├── openapi/           # Swagger decorators, Standard Schema → OpenAPI
│   │   ├── throttle/          # per-IP request limit
│   │   ├── http/              # JSON-only request bodies
│   │   └── clock/             # injectable clock (faked in tests)
│   └── modules/
│       ├── auth/              # accounts and sessions
│       │   ├── accounts.controller.ts, sessions.controller.ts  # validate, delegate, map
│       │   ├── account.service.ts, session.service.ts          # the rules
│       │   ├── account.repository.ts, session.repository.ts    # the only storage access
│       │   ├── *.entity.ts, views/   # entities in, views out
│       │   ├── auth.schemas.ts       # Zod request schemas
│       │   ├── auth.tables.ts        # Drizzle tables
│       │   ├── auth.errors.ts        # stable error codes
│       │   ├── session.guard.ts, session-cookie.ts
│       │   ├── passwords/     # scrypt hasher, password policy, common-password list
│       │   ├── limits/        # sign-in attempt limiter
│       │   └── index.ts
│       ├── sync/              # push/pull of changes: same pattern, plus conflict and effective-time rules
│       └── health/            # GET /api/v1/health
├── drizzle/                   # generated SQL migrations (+ meta/), applied at start-up
├── test/                      # e2e: *.e2e-spec.ts with supertest; support/ for test app, clock, devices
├── .env.example               # every variable with its default
├── drizzle.config.ts          # drizzle-kit (pnpm --filter api db:generate)
├── vitest.config.ts, vitest.config.e2e.ts
└── AGENTS.md                  # Nest CLI notes on this Nest version
```

#### `packages/contracts`

```
packages/contracts/src/
├── history.schemas.ts         # a remembered phrase as stored
├── annotations.schemas.ts     # an annotated image and its polygons as stored
├── sync.schemas.ts            # the sync wire format: push, pull, records
├── limits.ts                  # shared limits (lengths, counts)
└── index.ts
```

#### `docs`

```
docs/
├── specs/
│   ├── README.md              # every feature and the status of its spec, plan and tasks
│   └── <domain>/<feature>/    # search/{typeahead-results,query-history},
│       │                      # annotations/{polygon-editor,annotated-images},
│       │                      # auth/accounts, sync/user-data, platform/{prerender,pwa}
│       ├── spec.md            # WHAT and WHY: user stories, FRs, success criteria
│       ├── plan.md            # HOW: API contract, data, files, edge cases
│       └── tasks.md           # the checklist, each box ticked with evidence
├── adr/                       # NNNN-<title>.md decision records + README.md index
├── templates/                 # spec, plan, tasks and ADR templates
└── CLAUDE.md                  # rules for docs: statuses, frontmatter, traceability
```

### How the pieces talk

```mermaid
flowchart LR
    subgraph Browser
        W["apps/web<br/>Angular + NgRx"]
    end
    NASA["images-api.nasa.gov<br/>search + assets"]
    subgraph Server
        A["apps/api<br/>NestJS, /api/v1"]
        DB[("SQLite<br/>Drizzle")]
    end
    C["packages/contracts<br/>shared Zod schemas"]

    W -- "search, images (direct, no key)" --> NASA
    W -- "accounts, sessions, sync<br/>(same origin, session cookie)" --> A
    A --> DB
    C -. "imported by" .-> W
    C -. "imported by" .-> A
```

The web app calls the NASA library directly — it needs no key and allows
CORS ([ADR-0003](docs/adr/0003-nasa-images-over-other-public-apis.md)). The
API holds only what is per user: accounts, sessions and synced data. Search
works without the API; when the API is unreachable the header says the
account is unavailable and everything else carries on.

### Web (`apps/web`)

```
Route → Page → Store (NgRx) → Effects → Api → HttpClient → interceptors
                 ↓
            Components (inputs in, outputs out)
```

- **Routes** only lazy-load; feature state is provided with the route, so
  nothing of a feature is in the initial bundle.
- **Pages** read state with `store.selectSignal` and dispatch events; no
  `HttpClient`, no business rules.
- **NgRx Store, Effects and Entity**
  ([ADR-0002](docs/adr/0002-ngrx-store-over-signal-store.md)): one
  discriminated union per async view (`loading`, `error`, `empty`,
  `ready` …), entity collections for results, history and polygons; effects
  are the only place that touches an API, storage, a dialog or a timer.
- **Api** classes (`<domain>.api.ts`) validate responses with Zod
  (`zod/mini`) and map DTOs to models; one malformed item never fails a
  batch.
- **Interceptors** (`core/http/`): retry (only for network errors, 429 and
  5xx) → cache (phrase-grouped LRU with TTL; identical in-flight requests
  share one call) → session → error (every failure becomes one `AppError`
  with a stable code).
- **Zoneless, OnPush, signals** for component-local state; RxJS only for
  real streams (debounced search, retries) inside effects.
- **UI**: Angular Material 3 themed to resemble Aura, Tailwind 4 for
  layout, CDK virtual scroll
  ([ADR-0005](docs/adr/0005-angular-material-over-primeng-after-licence-change.md)).
  The polygon editor draws on a transparent canvas over a plain `<img>`.
- **Prerender and hydration**
  ([ADR-0013](docs/adr/0013-build-time-prerender-with-hydration.md)): the
  build renders `/`, `/search` and `/privacy` to static HTML with the
  server entry; there is no server at run time. Every other address starts
  from `index.csr.html`. The build fails if a prebuilt page makes a request,
  carries personal data or loses its scripts message.

Conventions in full: [`apps/web/CLAUDE.md`](apps/web/CLAUDE.md).

### API (`apps/api`)

```
Controller → Service → Repository → Entity        (View out)
```

- **Controllers** only validate, delegate and map to a View; **services**
  hold the rules; **repositories** are the only code that touches storage.
- **SQLite through Drizzle**, migrations generated by `drizzle-kit` and
  applied at start-up
  ([ADR-0006](docs/adr/0006-sqlite-through-drizzle-on-better-sqlite3.md)), on
  libSQL (`@libsql/client`): a local `file:` database in development and
  tests, Turso when deployed
  ([ADR-0014](docs/adr/0014-libsql-through-drizzle-for-a-hosted-database.md)).
- **Validation with Zod via Standard Schema**: Nest 12 validates bodies,
  queries and params natively, and `@nestjs/swagger` documents the same
  schemas. Environment variables are validated at start-up.
- **Sessions** are an opaque random token in an `HttpOnly`, `Secure`,
  `SameSite=Strict` `__Host-session` cookie, stored server-side only as a
  hash ([ADR-0007](docs/adr/0007-opaque-session-cookie-over-jwt.md));
  passwords are hashed with scrypt from `node:crypto`
  ([ADR-0008](docs/adr/0008-scrypt-from-node-crypto-for-passwords.md)).
- **Throttling**: one per-IP limit on every route, per-email sign-in limits
  and a per-account push limit; `helmet` security headers.
- **One envelope**: `{ "data": … }` on success,
  `{ "error": { "code": "auth.session-expired", "message": … } }` on
  failure, with stable machine codes.
- **Swagger UI** on `/docs` (not in production).

Endpoints, all under `/api/v1`: `health`, `accounts` (create, `me`,
`me/password`, delete `me`), `sessions` (sign in, sign out of `current` /
`others`) and `sync/changes` (push, pull). Conventions in full:
[`apps/api/CLAUDE.md`](apps/api/CLAUDE.md).

### Shared contracts (`packages/contracts`)

The persisted shapes of the history and polygons, the sync wire format and
the shared limits are Zod schemas in `@nasa-search/contracts`, imported by
both apps, so the web app and the API cannot disagree about a record. The
package is consumed from its built `dist/`: `pnpm install` builds it, and
the root scripts rebuild it first.

### How sync works

Each device keeps its own copy and an outbox of per-item changes (a phrase,
an image's polygons, a polygon — or its removal); one tab per browser
profile, chosen with a Web Lock, pushes the outbox and pulls everything
changed since its server-assigned cursor — on open, on return to the
foreground, when the connection returns and after each push. The server
orders changes by an "effective time" rebased from each device's clock, so
clock skew between devices cannot decide a conflict, and removals are kept
as tombstones so they are never resurrected
([ADR-0009](docs/adr/0009-per-item-sync-with-server-rebased-change-times.md)).

### Decisions

Every choice that ruled out a credible alternative is an ADR —
index in [`docs/adr/README.md`](docs/adr/README.md). The ones that shape the
code most: NgRx over signal store (0002), NASA Images (0003), Material +
Tailwind (0005), SQLite + Drizzle (0006), opaque session cookie (0007),
per-item sync (0009), build-time prerender (0013).

## Getting started

### Prerequisites

- **Node 24** — the version is in [`.nvmrc`](.nvmrc) (`nvm use`);
  `engines` requires at least 22.22.
- **pnpm** — the version is pinned in `package.json` → `packageManager`
  (`corepack enable` picks it up). Never npm or yarn.

### Install

```bash
nvm use
pnpm install        # all workspaces; also builds packages/contracts and installs git hooks
```

The API's database driver (`libsql`) installs a prebuilt binary for the
platform; nothing is compiled.

### Configure (optional)

Nothing is required for local development: the web app needs no keys, and
every API variable has a development default. To change one, copy
[`apps/api/.env.example`](apps/api/.env.example) to `apps/api/.env`.

| Variable                  | Default                 | Meaning                                                                                                           |
| ------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `PORT`                    | `3000`                  | API port                                                                                                          |
| `DATABASE_URL`            | `file:data/api.sqlite`  | libSQL URL: `file:` path relative to `apps/api` (git-ignored), or `libsql://…`                                    |
| `DATABASE_TIMEOUT_MS`     | `15000`                 | deadline of one transaction or the health check's query; then 503                                                 |
| `DATABASE_AUTH_TOKEN`     | none                    | token of a remote `libsql://` database (Turso); required then in production                                       |
| `CORS_ORIGINS`            | `http://localhost:4200` | comma-separated web origins allowed with credentials                                                              |
| `SESSION_COOKIE_SECURE`   | `true`                  | `false` only for a browser that refuses `Secure` cookies on `http://localhost`                                    |
| `TRUST_PROXY`             | `0`                     | proxy hops whose `X-Forwarded-For` is trusted                                                                     |
| `CLIENT_IP_HEADER`        | none                    | header an edge proxy names the visitor in (Netlify: `x-nf-client-connection-ip`), trusted on signed requests only |
| `EDGE_SIGNATURE_SECRET`   | none                    | secret of Netlify's signed proxy (`X-Nf-Sign`); with `CLIENT_IP_HEADER` in production                             |
| `API_REQUESTS_PER_MINUTE` | `120`                   | per-IP limit, any route                                                                                           |
| `SYNC_PUSHES_PER_MINUTE`  | `60`                    | sync pushes per account per minute                                                                                |
| `API_PROXY_TARGET`        | `http://localhost:3000` | web dev server only: where `/api` is forwarded                                                                    |

With `NODE_ENV=production` the API refuses to start unless `DATABASE_URL`,
`CORS_ORIGINS` and `TRUST_PROXY` are set explicitly.

### Run

```bash
pnpm dev:api        # API on http://localhost:3000 — Swagger UI on http://localhost:3000/docs
pnpm dev:web        # web app on http://localhost:4200
```

Run them in two terminals (or `pnpm dev` for every workspace's dev script
at once, including a watcher for `packages/contracts`). The Angular dev
server proxies `/api` to the API ([`apps/web/proxy.conf.mjs`](apps/web/proxy.conf.mjs)),
so the browser sees one origin and the session cookie behaves as in a
same-origin deployment. Search works without the API; accounts and sync
need it.

### Build

```bash
pnpm build                          # production builds of every workspace
pnpm --filter api start:prod        # run the built API (node dist/main)
```

The web build lands in `apps/web/dist/web/browser`: prebuilt `index.html`,
`search/index.html`, `privacy/index.html` and `index.csr.html` for every
other address — static files for any host that serves the web app and
`/api` from one origin. `pnpm --filter web build:csr` builds the same commit
without prerender, as a baseline for measurements. To look at the
production web build locally (HTTPS, HTTP/2, brotli, no API behind it):

```bash
node apps/web/e2e/perf/serve-dist.mts     # https://127.0.0.1:4400, self-signed certificate
```

## Deploy

Free tiers, deployed from GitHub on every push to `main`: the web app on **Netlify**
(`netlify.toml`), the API on a **Render** free web service (`render.yaml`), the database on
**Turso** (libSQL, [ADR-0014](docs/adr/0014-libsql-through-drizzle-for-a-hosted-database.md)).
Netlify proxies `/api/*` to Render, so the app and its API share one origin and the session
cookie stays host-only; the proxy is signed, and the API trusts the visitor's address only on
signed requests. The redirects are in `netlify.toml`; the build writes the cache headers and a
hash-based CSP from the real build output and fails the deploy when the build breaks a rule
(`scripts/deploy/netlify-build.mjs`; `pnpm check:deploy` runs the same check in CI). Step by step — accounts, secrets, first deploy, updates, backups, rollback:
[`docs/deploy.md`](docs/deploy.md).

## Testing and quality

| Command                        | What it runs                                                                                                                                      |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`                    | ESLint (flat config) in every workspace, including import-zone and Angular template rules                                                         |
| `pnpm typecheck`               | `tsc --noEmit` for every app, spec and e2e config                                                                                                 |
| `pnpm test`                    | unit tests: Vitest (Angular TestBed for web; services on in-memory SQLite for api), `node:test` for build scripts                                 |
| `pnpm test:e2e`                | API e2e (Vitest + supertest against the real app module), then web e2e (Playwright, NASA and account API mocked, desktop and Pixel 7, axe checks) |
| `pnpm test:e2e:live`           | one web journey against the real API (`:3100`, in-memory database)                                                                                |
| `pnpm test:e2e:prebuilt`       | after a build: the prebuilt pages in Chromium and Pixel 7, plus Firefox and WebKit without scripts                                                |
| `pnpm format` / `format:check` | Prettier write / check                                                                                                                            |
| `pnpm verify`                  | **the gate before "done"**: `format:check` → `lint` → `typecheck` → `test` → `test:e2e` → `test:e2e:live` → `build` → `test:e2e:prebuilt`         |

Tests name the requirement they prove (`FR-003: …`), so every functional
requirement in a spec can be traced to a test. Measurements, outside
`verify`:

```bash
pnpm --filter web perf               # scroll and polygon frame times, time to first results, sync under load
pnpm --filter web perf:first-page    # after a build: first page on a throttled phone, median of 5
pnpm --filter web perf:takeover      # after a build: typing and the account area at takeover
pnpm --filter web test:e2e:pwa       # two production builds under the service worker (platform/pwa)
```

Git hooks (`simple-git-hooks`): Prettier on staged files and commitlint
(Conventional Commits) on every commit.

## Performance

Measured on the production build; details and method in the specs' success
criteria and in [`HANDOFF.md`](HANDOFF.md).

| Measure                                                     | Result                                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- |
| Largest paint of `/` on a Pixel 7 profile (4x CPU, slow 4G) | **0.74 s** prerendered, against 2.84 s for the same commit client-only |
| Layout shift until usable, and from hydration takeover      | 0                                                                      |
| Lighthouse mobile, prebuilt `/`                             | performance 100, accessibility 100                                     |
| First results after typing stops (150 ms API)               | about 840 ms (300 ms pause + round trip + render)                      |
| Scrolling 2 000 loaded rows                                 | p95 17.3 ms per frame, no dropped frame; 10 row nodes in the DOM       |
| Dragging / rotating 20 polygons of 50 vertices              | p95 17.8 / 17.1 ms per frame, no dropped frame at 60 Hz                |
| Requests for a 10-character burst of typing                 | 1                                                                      |

Bundle budgets are enforced by the build; the dialog and editor code load
lazily, prefetched when the browser is idle after the search page is drawn.

### Offline and repeat visits (`platform/pwa`, measured 2026-12-06)

The same throttled phone profile, Chromium, after one complete visit; the
worker answers every navigation with `index.csr.html`, so a start from the
device draws the app itself (owner, 2026-12-06). Medians of 5
(`e2e/pwa/measure.pwa-spec.ts`, in `pnpm --filter web test:e2e:pwa`).

| Measure (target)                                            | Measured                                                                                              |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Repeat visit, field accepts typing (SC-001: ≤ 1 s)          | **0.34 s**, no app file from the network                                                              |
| Offline start, history suggested (SC-003: ≤ 2 s)            | **0.33 s**; unthrottled, 20/20 starts across restarts in Chromium, Firefox and WebKit, all < 0.2 s    |
| First visit usable vs `main` (SC-002: ≤ +5 %)               | **2.80 s** vs 2.68 s on `main` 38274eb (+4.4 %); largest paint 0.70 s on both                         |
| First visit performance score (SC-002: ≥ 90)                | **100** (accessibility 100; LCP 0.8 s, CLS 0, TBT 60 ms) — Lighthouse 13.7.0 mobile, run by the owner |
| Offline: saved results / saved image with polygons (SC-004) | 30–35 ms (≤ 100 ms) / 93–97 ms (≤ 500 ms), unthrottled                                                |

The initial bundle grows 419.3 → 428.9 kB raw with the worker's client and
the deferred shell blocks.

## Project workflow

Every feature goes through spec-driven development, each step a file
committed on the feature's branch:

1. **Decision** — the owner's words, dated, into the journal.
2. **Spec** (`spec.md`) — WHAT and WHY: user stories with Given/When/Then,
   numbered functional requirements (FR-001…), measurable success criteria;
   technology-agnostic.
3. **Plan** (`plan.md`) — HOW: API contract, data, files, edge cases, each
   section citing its FRs.
4. **Tasks** (`tasks.md`) — the checklist; each box is ticked with evidence
   (commit hash, test counts).
5. **Implement** — test first.
6. **Verify, review, QA** — `pnpm verify`, a review of the diff, then a
   black-box QA pass against the spec on the running app.

Bug fixes, refactors and dependency bumps skip steps 2–4.

| Where                                          | What                                                                                                              |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [`docs/specs/README.md`](docs/specs/README.md) | every feature with the status of its spec, plan and tasks                                                         |
| [`docs/adr/README.md`](docs/adr/README.md)     | every architectural decision                                                                                      |
| [`docs/CLAUDE.md`](docs/CLAUDE.md)             | rules for docs: statuses, frontmatter, FR traceability                                                            |
| [`HANDOFF.md`](HANDOFF.md)                     | the work journal: what is in progress, known issues, environment traps                                            |
| [`handoff/`](handoff/)                         | journal sections: [decisions](handoff/decisions.md), [deviations](handoff/deviations.md), [done](handoff/done.md) |
| [`CLAUDE.md`](CLAUDE.md), `apps/*/CLAUDE.md`   | repository rules: layout, naming, TypeScript, git, definition of done                                             |

Commits follow Conventional Commits in English
(`feat(search): list with pagination`), one branch per feature
(`feat/<domain>-<feature>`).
