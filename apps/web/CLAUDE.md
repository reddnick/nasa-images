# apps/web — Angular

Angular app (standalone, signals, zoneless, OnPush by default). Global rules — layout,
naming, TypeScript, git, definition of done — are in the root `CLAUDE.md`.
How to build a feature step by step: the `angular-feature` skill.

## Structure

```
proxy.conf.mjs                 # dev server: /api → API_PROXY_TARGET (default :3000), one origin for the cookie
playwright.config.ts           # e2e, NASA and account API mocked (e2e/fixtures/test.ts)
playwright.live.config.ts      # one journey against the real API (:3100) — pnpm test:e2e:live
playwright.first-page.config.ts  # first page and takeover on the audit's mobile profile, built output on :4400 — pnpm perf:first-page, perf:takeover
playwright.prebuilt.config.ts  # the prebuilt pages in the browser, built output on :4401 — pnpm test:e2e:prebuilt (in `pnpm verify`)
scripts/                       # build steps run by `pnpm build` (preload-first-page.mts, check-prebuilt-pages.mts), node:test specs in `pnpm test`
src/
├── main.ts
├── main.server.ts             # server entry: the build renders the prebuilt pages with it (ADR-0013), never shipped
├── index.html                 # + the inline start-up script: load watchdog (FR-013), one reload on a stale page (FR-018)
├── styles/                    # styles.css: Tailwind + tailwindcss-primeui + @theme tokens (ADR-0004)
└── app/
    ├── app.config.ts          # providers: router, hydration, takeover mark, http + interceptors, error handler
    ├── app.config.server.ts   # + server-only providers: no session check, no network, render errors fail the build
    ├── app.routes.ts          # top-level routes — lazy-loads each feature's routes
    ├── app.routes.server.ts   # what is prebuilt: `''`, `search`, `privacy`; everything else client-only
    ├── app.component.ts       # shell: header, <router-outlet>, global toasts
    ├── core/                  # app-wide singletons, imported once
    │   ├── config/            # NASA_API_BASE_URL, ACCOUNT_API_BASE_URL and other InjectionTokens
    │   ├── http/              # interceptors: retry → cache → session → error (AppError, API envelope)
    │   ├── auth/              # SessionEvents: a session the server stopped accepting (no feature import)
    │   ├── store/             # devtools action sanitizer (passwords redacted)
    │   └── error/             # AppError type
    ├── shared/                # reusable, domain-free
    │   ├── ui/                # presentational components (button, spinner, empty-state…)
    │   ├── pipes/ directives/ utils/
    │   └── index.ts
    └── features/<domain>/     # one folder per business domain
        ├── data/              # <domain>.api.ts, <domain>.models.ts, <domain>.mapper.ts
        ├── state/             # NgRx (ADR-0002): <domain>.actions.ts, .reducer.ts, .selectors.ts, .effects.ts
        ├── pages/<page>/      # routed containers: <page>.page.ts/.html/.scss
        ├── components/        # presentational, feature-local
        ├── <domain>.routes.ts # lazy routes — loadComponent only
        └── index.ts           # public API: routes + what other features may use
```

Dependencies point down — `features → shared → core` — and a domain
reaches another domain only through its `index.ts`. ESLint enforces it
(`import-x/no-restricted-paths` in `eslint.config.mjs`): when you add a
domain, add its zone there (`target: './features/<new>'`, `from:
'./features'`, `except: ['./<new>', './<other>/index.ts', …]`).

The shared schemas of `@nasa-search/contracts` enter a domain only through
its own `data/*.schemas.ts`, which re-exports them (and `core/config/**`
for limits); ESLint refuses the import anywhere else. After editing
`packages/contracts/src`, run `pnpm build:contracts` before an app-only
command.

## Prebuilt pages (ADR-0013)

`pnpm build` prerenders `/`, `/search` and `/privacy` and the browser
hydrates them; every other address starts from `index.csr.html`. Rules
that follow:

- **Start-up code renders on the server without HTTP, storage or a
  window**, or is provided browser-only in `app.config.server.ts`. A
  request while a page is built is refused and fails the build
  (`core/http/no-network.interceptor.ts`, `core/error/server-error-handler.ts`).
- What a prebuilt page draws must be what the browser draws on its first
  render, or hydration fails (`NG05xx`): no `[value]` on a field the user
  may already have typed in, no state that only the browser knows in
  the first render.
- Code that reacts to the first page (focus, typed text) checks
  `isFirstPage` (`core/lifecycle/takeover.ts`); later pages behave as
  before.
- `pnpm build` fails if a prebuilt page carries personal data, redirects
  or loses its autofocus or scripts message (`scripts/check-prebuilt-pages.mts`).

## Layers

```
Route → Page → Store (NgRx) → Effects → Api → HttpClient
                 ↓
            Components (inputs in, outputs out)
```

- **Route file** — only `loadComponent` / `loadChildren`, guards, resolvers,
  and `providers: [provideState(…), provideEffects(…)]` for feature state
  that belongs to the route. No logic.
- **Page** (`*.page.ts`) — a routed container. Injects `Store`, reads state
  with `store.selectSignal(selector)`, dispatches actions on user events.
  No `HttpClient`, no business rules, no `subscribe`, no facade in between
  (ADR-0002).
- **State** (`state/`, ADR-0002) — the feature's logic, split by role:
  - `*.actions.ts` — `createActionGroup({ source: '<Domain>' })`; events
    named for what happened (`inputChanged`, `batchLoaded`), not commands.
  - `*.reducer.ts` — `createFeature` + `createReducer`; pure transitions
    over one discriminated union; entity collections through
    `createEntityAdapter`. Only serializable data (no `Date`, no class
    instances, no `Path2D`); `runtimeChecks` are on in development.
  - `*.selectors.ts` — memoised `createSelector`s; every derived shape the
    template needs is a selector, not template arithmetic.
  - `*.effects.ts` — functional `createEffect`s: the only place that
    calls an Api, a dialog, storage or a timer. Dialogs open through
    `LazyDialog` (`shared`), never `inject(MatDialog)`: Material's dialog
    code loads on the first open — or before, at the first idle period
    after the search page is drawn (`prefetchWhenIdle`) — and `pnpm build`
    fails if it reaches the first page (perf item 4). Streams that are really
    streams (debounce, switchMap, retry) live here.
  - State that no other component needs (a draft being drawn, a drag in
    progress, hover) stays in component signals and reaches the store when
    it becomes a fact.
- **Api** (`*.api.ts`) — thin `HttpClient` wrapper. One method per endpoint,
  typed request/response, validates the response with a Zod schema in
  `*.schemas.ts`, maps DTO → model through `*.mapper.ts`. No state.
- **Component** (`*.component.ts`) — presentational: `input()` in,
  `output()` out, no injected services (except pure ones like a pipe).

## Naming

| Kind               | File                       | Class / symbol                                    |
| ------------------ | -------------------------- | ------------------------------------------------- |
| Page               | `recipe-list.page.ts`      | `RecipeListPage`                                  |
| Component          | `recipe-card.component.ts` | `RecipeCardComponent`                             |
| Actions            | `recipe.actions.ts`        | `recipeActions`                                   |
| Reducer / feature  | `recipe.reducer.ts`        | `recipeFeature`, `recipeReducer`, `recipeAdapter` |
| Selectors          | `recipe.selectors.ts`      | `selectRecipes`, `selectRecipeById`               |
| Effects            | `recipe.effects.ts`        | `recipeEffects` (object of `createEffect`s)       |
| Schemas            | `recipe.schemas.ts`        | `recipeDtoSchema`                                 |
| Api                | `recipe.api.ts`            | `RecipeApi`                                       |
| Models             | `recipe.models.ts`         | `Recipe`, `RecipeDto`                             |
| Mapper             | `recipe.mapper.ts`         | `toRecipe(dto)`                                   |
| Routes             | `recipe.routes.ts`         | `RECIPE_ROUTES`                                   |
| Guard              | `auth.guard.ts`            | `authGuard` (function)                            |
| Interceptor        | `error.interceptor.ts`     | `errorInterceptor`                                |
| Pipe / Directive   | `duration.pipe.ts`         | `DurationPipe`                                    |
| Injection token    | `api-base-url.token.ts`    | `API_BASE_URL`                                    |
| Component selector | —                          | `app-recipe-card`                                 |

The CLI is configured to generate these suffixes (`angular.json` →
`schematics`, set by `scripts/bootstrap.sh`; ADR-0001). For the kinds the
CLI has no generator for, pass the type:

```bash
ng g component features/recipe/components/recipe-card   # recipe-card.component.ts
ng g component features/recipe/pages/recipe-list --type=page
ng g service features/recipe/data/recipe --type=api     # recipe.api.ts   → RecipeApi
# NgRx files (actions, reducer, selectors, effects) have no generator here —
# copy the shapes from features/search/state/.
ng g guard core/auth/auth --functional                  # auth.guard.ts
```

## Angular rules

- **Standalone only**, no NgModules.
- **OnPush everywhere.** Since v22 it is the default: do not write
  `changeDetection` at all — no `Eager` opt-out, no redundant `OnPush`
  (lint-enforced). Data passed to components is immutable: new references,
  not mutations.
- **Feature state is NgRx** (ADR-0002), read with `store.selectSignal`.
  **Signals for component-local state**: `signal`, `computed`,
  `linkedSignal`. RxJS stays for streams that are really streams (debounced
  search, retries) and lives in effects, not components.
- **Function APIs**: `input()`, `input.required()`, `output()`, `model()`,
  `viewChild()`; `inject()` instead of constructor injection (lint-enforced).
- **No manual `subscribe` in components.** If unavoidable,
  `takeUntilDestroyed()`.
- **Built-in control flow**: `@if`, `@for (…; track item.id)`, `@switch`,
  `@defer` for heavy below-the-fold parts. `track $index` only for static lists.
- **Templates stay dumb**: no method calls except signal reads, no
  arithmetic beyond trivial; derive in a `computed`. An event binding may
  call a signal or model setter (`(input)="value.set(field.value)"`) or
  emit an output — that is the whole of its logic.
- **Every async view renders four states**: loading, error (with retry),
  empty, data. Model it as one discriminated union in the store, not three
  booleans.
- **Forms**: typed reactive forms (or signal forms when the Angular version
  marks them stable). Validation messages come from one place, not inline
  strings scattered across templates.
- **HTTP errors** are mapped once, in `core/http/error.interceptor.ts`, to an
  `AppError { code, message }`; stores decide what the user sees.
- **Config** comes through `InjectionToken`s (`API_BASE_URL`), not by
  importing `environment.ts` all over the app.
- **No direct DOM**: no `document` / `window` globals (lint-enforced) —
  `inject(DOCUMENT)`, `Renderer2`, or a directive.
- **Images** through `NgOptimizedImage` (`ngSrc`).
- **Accessibility** is lint-enforced in templates (labels, alt, keyboard
  handlers, button types). Interactive elements are `<button>` / `<a>`, never
  a clickable `<div>`.

## Styles

- **Angular Material + Tailwind** (ADR-0005). Components come from
  Angular Material, imported one by one (`MatButton`, `MatInput`,
  `MatFormField`, `MatProgressSpinner`, `MatDialog`…); layout and spacing
  are Tailwind utilities in the template. Colours come from the Material 3
  theme in `src/styles.scss` (palettes generated from Aura's seeds, emerald
  - slate, `theme-type: color-scheme`) and reach templates through the
    `@theme inline` tokens that map Tailwind names onto `--mat-sys-*`
    variables: `bg-surface`, `bg-surface-container`, `text-on-surface`,
    `text-on-surface-variant`, `border-outline-variant`, `bg-primary`,
    `bg-secondary-container`. No hardcoded hex anywhere, no `--mat-sys-*`
    read by hand in components.
- Aura's look is reproduced with `mat.*-overrides` mixins in
  `src/styles.scss` (6 px radii, thin outlines, density 0) — one file,
  never per component.
- Icons are inline SVG in the template (`aria-hidden="true"`); no icon
  font and no network request for an icon.
- Project tokens (row height, thumbnail size, z-indices) are `@theme`
  variables in `src/styles.css`, used as `h-[var(--row-height)]`.
- A component has an SCSS file only for what utilities cannot express
  (`contain`, grid areas, canvas sizing). `prettier-plugin-tailwindcss`
  orders classes; do not hand-sort them.
- Mobile-first; the layout works at 360 px without horizontal scroll.
- No `::ng-deep`. No inline `style=""` in templates.

## Tests

- Runner: **Vitest** via the Angular builder (`ng test`).
- Reducers: pure tests — every action, every state of the union.
- Selectors: `selector.projector(...)` with hand-built state.
- Effects: marble tests with `provideMockActions` and a mocked Api;
  timers through the test scheduler.
- Api: `provideHttpClientTesting()` + `HttpTestingController` — request
  shape, schema failure, error mapping.
- Pages: `provideMockStore({ initialState })`, assert what the user sees
  in each state and that events dispatch the right action.
- Pages: render with `TestBed`, assert what the user sees in each state
  (loading / error / empty / data) and that events reach the store.
- Presentational components: inputs → DOM, DOM events → outputs.
- Query the DOM by role/text the user sees, not by CSS class.

## Commands

```bash
pnpm --filter web dev          # ng serve
pnpm --filter web test         # ng test (Vitest), single run
pnpm --filter web lint         # eslint
pnpm --filter web typecheck    # tsc --noEmit for app and spec configs
pnpm --filter web build        # production build
pnpm --filter web test:e2e     # Playwright on :4300, APIs mocked
pnpm --filter web test:e2e:live  # one journey: real API on :3100 + ng serve on :4301
pnpm --filter web build:csr    # the same commit without prerender — the baseline for the perf runs
pnpm --filter web test:e2e:prebuilt  # after a build: the prebuilt pages in Chromium, Pixel 7 (+ Firefox, WebKit without scripts)
pnpm --filter web perf:first-page  # after a build: FCP, LCP, usable, CLS, takeover shift, rounds — median of 5 cold runs
pnpm --filter web perf:takeover    # after a build: typing and the account area at takeover, 20 attempts each
```
