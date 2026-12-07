---
spec: ./spec.md
tasks: ./tasks.md
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-07
related-adrs: [ADR-0001, ADR-0002, ADR-0003, ADR-0005]
---

# Plan: Typeahead Results

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Summary

The feature lives entirely in `apps/web` — the web app calls the NASA Image
and Video Library directly (decision 2026-12-03; no `apps/api` endpoint).
State is an NgRx feature `search` (ADR-0002): one discriminated union for
the result view, results kept in an `@ngrx/entity` collection in the
source's order, and three effects — the typeahead pipeline (FR-001,
FR-003–FR-006), batch loading (FR-008–FR-011) and outcome reporting
(FR-007). Network concerns are three functional interceptors in `core/http`:
`cache` (FR-014, FR-015), `retry` (FR-017) and `error` (FR-018, FR-019).
The list is a CDK virtual scroll viewport with a fixed row height (FR-012,
FR-013); rows are rendered by a presentational component with lazy, fixed-
size thumbnails (FR-016, FR-022). Keyboard and screen-reader behaviour
follow the listbox pattern with `aria-activedescendant` so virtual
recycling never loses focus (FR-024, FR-027). PrimeNG (Aura preset,
ADR-0004) provides the field, progress and button primitives; Tailwind
utilities do layout and spacing, and the theme follows the system colour
scheme through `darkModeSelector: 'system'` (FR-025, FR-026). All numeric
limits of the spec live in one injectable config so tests can shrink them.

Key decisions:

- **Cache at the HTTP layer, not in the store.** The store holds only the
  current search (FR-005); the interceptor remembers 50 phrases × their
  batches for 5 minutes and merges identical in-flight requests. Returning
  to a phrase replays cached batches through the normal effect path, so the
  reducer has one code path.
- **Two guards against stale answers.** `switchMap` abandons the previous
  request (with `withFetch()` it is really aborted), and the reducer still
  drops any success whose phrase is not the current one.
- **Limits in one place.** `SEARCH_CONFIG` injection token: pause 300 ms,
  min 2 / max 100 characters, batch 50, prefetch 40 rows, cache 5 min /
  50 phrases, retries 2 (500 ms, 1 500 ms), browse cap 10 000.

## Data model

No persisted data in this feature. In-memory models in
`features/search/data/search.models.ts`:

### `SearchResult` (one row)

| Field          | Type                                                                                             | Constraints                                                                                                                                                                                                          | FR              |
| -------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `id`           | `string`                                                                                         | NASA `nasa_id`, entity key                                                                                                                                                                                           | FR-008, FR-023  |
| `title`        | `string`                                                                                         | non-empty, from `data[0].title`                                                                                                                                                                                      | FR-022          |
| `dateCreated`  | `string` (ISO 8601)                                                                              | from `data[0].date_created`                                                                                                                                                                                          | FR-022          |
| `center`       | `string \| null`                                                                                 | from `data[0].center`                                                                                                                                                                                                | FR-022          |
| `thumbnailUrl` | `string`                                                                                         | `rel: "preview"` link, `encodeURI`-ed, host allow-list                                                                                                                                                               | FR-016, FR-022  |
| `image`        | `{ url: string; width: number \| null; height: number \| null; aspect: number \| null } \| null` | best variant by preference `medium` → `large` → `small` → `orig`; dims from the link when present; `aspect` from that link, else from the largest sized link of the item (polygon editor FR-002, changed 2026-12-03) | FR-023 (viewer) |

### `SearchState` (NgRx feature `search`)

```ts
type Tail =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; error: AppError }
  | { kind: 'end' }
  | { kind: 'capped'; shown: number };

type SearchState =
  | { status: 'idle' }
  | { status: 'too-short'; phrase: string }
  | { status: 'loading'; phrase: string }
  | { status: 'error'; phrase: string; error: AppError }
  | { status: 'empty'; phrase: string }
  | {
      status: 'ready';
      phrase: string;
      total: number;
      results: EntityState<SearchResult>; // adapter, ids in source order
      nextPage: number; // 1-based page of the next batch
      tail: Tail;
      scrollIndex: number; // FR-021
    };
```

| Field         | Constraints                                                                                                                                         | FR             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `phrase`      | normalised (`normalisePhrase`), 2–100 chars                                                                                                         | FR-002, FR-004 |
| `total`       | `metadata.total_hits`                                                                                                                               | FR-010         |
| `results`     | `createEntityAdapter<SearchResult>({ selectId: r => r.id, sortComparer: false })` — insertion order = source order; `addMany` ignores duplicate ids | FR-008         |
| `nextPage`    | starts at 1; `tail` becomes `end` when `ids.length >= total`, `capped` when `(nextPage − 1) × 50 >= 10 000`                                         | FR-009–FR-011  |
| `scrollIndex` | last `scrolledIndexChange`, written on page destroy                                                                                                 | FR-021         |

Storage: in-memory NgRx feature state, registered on the lazy `search`
route with `provideState(searchFeature)`; it outlives the page, which is
what FR-021 needs. Nothing is persisted (query history persists its own
state in its own plan).

`SEARCH_CONFIG` (`core/config/search-config.token.ts`):

| Key              | Default       | FR     |
| ---------------- | ------------- | ------ |
| `pauseMs`        | `300`         | FR-003 |
| `minLength`      | `2`           | FR-004 |
| `maxLength`      | `100`         | FR-004 |
| `batchSize`      | `50`          | FR-008 |
| `prefetchRows`   | `40`          | FR-009 |
| `browseCap`      | `10000`       | FR-011 |
| `cacheTtlMs`     | `300000`      | FR-014 |
| `cacheMaxGroups` | `50`          | FR-014 |
| `retryDelaysMs`  | `[500, 1500]` | FR-017 |

## API contract

**No `apps/api` endpoint.** The web app calls the public NASA API directly
(decision 2026-12-03). This section documents the external contract the
`NasaImagesApi` depends on; every response is parsed with Zod before it
reaches the store (root `CLAUDE.md` → "validate at every boundary").

### `GET {nasaApiBaseUrl}/search` — FR-008, FR-010, FR-011

**Auth:** none. CORS: `Access-Control-Allow-Origin: *`. Server
`Cache-Control: public, max-age=300`.

**Request** (query string, built by `NasaImagesApi.search(phrase, page)`):

| Param        | Value             | Notes                                          |
| ------------ | ----------------- | ---------------------------------------------- |
| `q`          | normalised phrase | URL-encoded                                    |
| `media_type` | `image`           | still images only (spec Assumptions)           |
| `page`       | `1…200`           | `page × page_size ≤ 10 000` or the API refuses |
| `page_size`  | `50`              | `SEARCH_CONFIG.batchSize`                      |

`HttpContext`: `CACHE_POLICY = { group: phrase, ttlMs: cacheTtlMs, isValid }`,
`RETRY_POLICY = { delaysMs: retryDelaysMs }`. `isValid` (2026-12-07,
annotated-images review MEDIUM 3): the interceptor keeps only an answer
that passes `nasaSearchResponseSchema`, so a malformed body is never
replayed from the cache.

**Lookup by id** (`NasaImagesApi.lookup(id)`, for `annotations/annotated-images`
D1, 2026-12-07): the same endpoint with `nasa_id=<id>&media_type=image`;
the item whose `nasa_id` is exactly `id` → `SearchResult` (`toSearchResult`),
none → `null`; `CACHE_POLICY = { group: 'nasa_id', … }` (one group for every
lookup, so they never evict a phrase) and the same `RETRY_POLICY`.
Exported through `features/search/index.ts`.

**Response `200`** (fields used; `nasaSearchResponseSchema` in
`nasa-images.schemas.ts`, `passthrough` on unknown fields):

```json
{
  "collection": {
    "metadata": { "total_hits": 20299 },
    "items": [
      {
        "data": [
          {
            "nasa_id": "PIA12235",
            "title": "Nearside of the Moon",
            "date_created": "2009-09-24T18:00:22Z",
            "center": "JPL"
          }
        ],
        "links": [
          {
            "rel": "preview",
            "render": "image",
            "href": "https://images-assets.nasa.gov/image/PIA12235/PIA12235~thumb.jpg",
            "width": 640,
            "height": 640
          },
          {
            "rel": "alternate",
            "render": "image",
            "href": "https://images-assets.nasa.gov/image/PIA12235/PIA12235~medium.jpg",
            "width": 859,
            "height": 1280
          },
          {
            "rel": "canonical",
            "render": "image",
            "href": "https://images-assets.nasa.gov/image/PIA12235/PIA12235~orig.jpg",
            "width": 800,
            "height": 800
          }
        ]
      }
    ]
  }
}
```

Facts verified on 2026-12-03 (100-item sample for `moon`): `links` and a
`preview` link with dimensions on 100/100 items; `~orig` on 100, `~small`
on 75, `~medium` on 14, `~large` on 10; dimensions missing on 1 `~orig`;
6 `href`s contain spaces; `page_size` up to 200 is accepted but 100 is the
documented maximum.

**Errors** (as the web app classifies them in `error.interceptor.ts`):

| Source outcome                                  | `AppError.code`       | Retried (FR-017) | UI (FR-018)                                                              |
| ----------------------------------------------- | --------------------- | ---------------- | ------------------------------------------------------------------------ |
| network failure, status `0`                     | `network.offline`     | yes              | error / tail error                                                       |
| `429`, `5xx`                                    | `network.unavailable` | yes              | error / tail error                                                       |
| `4xx` other (incl. the `{ reason }` cap answer) | `request.rejected`    | no               | error; cap is pre-empted by `tail: capped` so this only happens on a bug |
| `200` but schema parse fails                    | `response.invalid`    | no               | error                                                                    |

Verified on 2026-12-03 (T022): the "Maximum number of search results have
been displayed" answer is `400` with `{ "reason": "…" }`, so it maps to
`request.rejected` and is not retried. The effect never requests past the
cap (`tail: capped`), so this mapping is defensive only. A request without
`q` answers `200` with unrelated items — another reason the typeahead never
sends an empty phrase (FR-004).

## Web

| Route     | Page           | Actions dispatched                                                                                       | FR            |
| --------- | -------------- | -------------------------------------------------------------------------------------------------------- | ------------- |
| `/`       | `SearchPage`   | same as `/search` — both addresses draw the prebuilt search page, no redirect (prerender Q4, 2026-12-05) | FR-001–FR-024 |
| `/search` | `SearchPage`   | `inputChanged`, `loadMore`, `retry`, `retryTail`, `resultActivated`, `scrollIndexSaved`                  | FR-001–FR-024 |
| `/**`     | `NotFoundPage` | — (title "Page not found · NASA Image Search", link to `/search`; added 2026-12-06)                      | FR-028        |

The `search` route lazy-loads `SEARCH_ROUTES` with
`providers: [provideState(searchFeature), provideEffects(searchEffects)]`.
The viewer of `annotations/polygon-editor` opens as a dialog over
`/search`; it is not a route.

### Actions (`search.actions.ts`, `createActionGroup({ source: 'Search' })`)

| Action                                                               | Who                           | FR             |
| -------------------------------------------------------------------- | ----------------------------- | -------------- |
| `inputChanged({ raw })`                                              | `SearchBoxComponent`          | FR-001         |
| `phraseSettled({ phrase })` — after normalise + pause + length rules | typeahead effect              | FR-002–FR-004  |
| `inputTooShort({ phrase })` / `inputCleared()`                       | typeahead effect              | FR-004, FR-006 |
| `searchRequested({ phrase })`                                        | typeahead effect              | FR-005         |
| `batchLoaded({ phrase, page, total, results })`                      | load effect                   | FR-008         |
| `batchFailed({ phrase, page, error })`                               | load effect                   | FR-017, FR-018 |
| `loadMore()`                                                         | `ResultListComponent`         | FR-009         |
| `retry()` / `retryTail()`                                            | page                          | FR-019         |
| `searchSucceeded({ phrase, total, at })` / `searchEmpty({ phrase })` | report effect                 | FR-007         |
| `resultActivated({ id })`                                            | `ResultRowComponent` via list | FR-023         |
| `scrollIndexSaved({ index })`                                        | page, on destroy              | FR-021         |

### Effects (`search.effects.ts`, functional)

1. **typeahead** — `inputChanged` → `map(normalisePhrase)` →
   `debounceTime(pauseMs)` → `distinctUntilChanged` → branch: empty →
   `inputCleared`; `< minLength` → `inputTooShort`; else
   `searchRequested`. `debounceTime` is skipped when the action carries
   `immediate: true` (query-history picks a suggestion and must search at
   once — FR-014 of that spec).
2. **load** — `merge(searchRequested → page 1, loadMore → nextPage)` →
   `concatLatestFrom(selectLoadRequest)` → filter out when `tail` is
   `loading`/`end`/`capped` or status is not `ready` (for `loadMore`) →
   `switchMap` on `searchRequested` (abandons the previous phrase), `exhaustMap`
   on `loadMore` (one batch in flight) → `NasaImagesApi.search` → `batchLoaded`
   / `batchFailed`. Implemented as two effects sharing one helper so the
   operators stay honest.
3. **report** — `batchLoaded` with `page === 1` → `total > 0 ?
searchSucceeded : searchEmpty`. Query history subscribes to
   `searchSucceeded` (its plan).
4. **announce** — `batchLoaded`/`searchEmpty`/`batchFailed` →
   `LiveAnnouncer.announce(...)`, `{ dispatch: false }` (FR-027).

### Reducer rules (`search.reducer.ts`, `createFeature({ name: 'search' })`)

A reducer cannot inject, so the limits it needs (`batchSize`, `browseCap`)
come through a factory: `createSearchFeature(config)`;
`searchFeature = createSearchFeature(DEFAULT_SEARCH_CONFIG)` is what the
route registers, and tests build a feature with smaller numbers. The same
pattern is used by the history and annotations features.

- `searchRequested` → `{ status: 'loading', phrase }` (drops results —
  FR-005; the cache makes the re-fetch instant).
- `batchLoaded` with `phrase !== state.phrase` → ignored (second guard).
- `batchLoaded` page 1: `total === 0` → `empty`; else `ready` with
  `adapter.setAll`, `nextPage: 2`, `tail` computed. Later pages →
  `adapter.addMany`, `nextPage + 1`, `tail` computed:
  `ids.length >= total` → `end`; `(nextPage − 1) × batchSize >= browseCap` →
  `capped` with `shown: ids.length`; else `idle`.
- `batchFailed` page 1 → `error`; later page → `tail: error`.
- `loadMore` → `tail: loading` only when `tail.kind === 'idle'`.
- `retry` → `searchRequested` handled in the effect, not the reducer.
- `inputCleared` → `idle`; `inputTooShort` → `too-short`.
- `scrollIndexSaved` → `scrollIndex` (ready only).

### Selectors (`search.selectors.ts`)

`selectSearchState`, `selectStatus`, `selectPhrase`, `selectResults`
(`adapter.getSelectors` on the ready branch, `[]` otherwise),
`selectTotal`, `selectTail`, `selectLoadRequest` (`{ phrase, nextPage,
tail, status }`), `selectCounts` (`{ loaded, total }` for FR-010),
`selectScrollIndex`. All memoised; the page reads them with
`store.selectSignal`.

### Components

| Component                      | Kind             | Inputs / outputs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | FR                                     |
| ------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| `SearchPage`                   | routed container | reads selectors; dispatches; owns the `aria-live` region; restores `scrollIndex` on init via `viewChild(ResultListComponent)`                                                                                                                                                                                                                                                                                                                                                                                                                                                              | FR-018, FR-021, FR-027                 |
| `SearchBoxComponent`           | presentational   | `value` model, `maxLength` input, `(valueChange)`, `(arrowDown)`; `p-iconfield` + `<input pInputText maxlength>` (PrimeNG); autofocus on init                                                                                                                                                                                                                                                                                                                                                                                                                                              | FR-001, FR-004, FR-024                 |
| `ResultListComponent`          | presentational   | `results`, `total`, `tail` inputs; `(loadMore)`, `(activate)`, `(scrollIndex)`, `(escape)`; `cdk-virtual-scroll-viewport [itemSize]="ROW_HEIGHT"`, `role="listbox"`, `tabindex="0"`, `aria-activedescendant`, `activeIndex` signal with Arrow/Home/End/Enter/Space handling, `scrollToIndex` keeps the active row visible; each row sits at its absolute index (`top`) inside one container whose transform cancels the CDK's wrapper offset (`virtual-row(s).directive.ts`), so recycling reports no layout shift; emits `loadMore` when `renderedRange.end >= ids.length − prefetchRows` | FR-009, FR-012, FR-013, FR-023, FR-024 |
| `ResultRowComponent`           | presentational   | `result`, `active` inputs; `role="option"`, fixed height, `<img ngSrc fill loading="lazy">` in a fixed box with `object-fit: cover`, `(error)` → placeholder; title, date (`DatePipe`), centre                                                                                                                                                                                                                                                                                                                                                                                             | FR-016, FR-022                         |
| `ListTailComponent`            | presentational   | `tail`, `counts` inputs; `(retry)`; renders loading-more / end / capped / tail-error with "Try again"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | FR-010, FR-011, FR-019                 |
| `AsyncStateComponent` (shared) | presentational   | `kind: 'hint' \| 'loading' \| 'empty' \| 'error'`, `message`, `(retry)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | FR-018–FR-020                          |

UI states on the page: hint (`idle`, `too-short`) · loading · error
(retry) · empty · data (with tail states). Each state is one `@switch`
branch on `status()`. The hint is its title alone (FR-018 changed
2026-12-06: no "Results appear as you type" sentence). The field's row
ends with the routes' slot (`SEARCH_ROW_EXTRA`, rendered by
`RowExtraDirective`, ADR-0015) — `annotations/annotated-images`'
"Images with polygons" — after "Clear history".

### Keyboard model (FR-024)

- Field: Arrow Down → `focus()` the listbox (when it has rows).
- Listbox: Arrow Up/Down move `activeIndex` (clamped), Home/End jump,
  Enter/Space → `activate(active id)`, Escape → `escape` → page focuses the
  field. `activeIndex` changes call `viewport.scrollToIndex` only when the
  row is outside `renderedRange`.
- Focus stays on the listbox element, so recycling of row nodes by the
  viewport never loses it.

### Styling (FR-025, FR-026)

- `src/styles/styles.css`: `@import "tailwindcss"; @plugin
"tailwindcss-primeui";` then `@theme { --row-height: 88px;
--thumb-size: 72px; --z-sticky: 10; }` — project tokens as Tailwind theme
  variables; colours are never declared here, they come from the PrimeNG
  theme through the plugin's utilities (`bg-surface-0`, `text-color`,
  `text-muted-color`, `border-surface`, `dark:`).
- `app.config.ts`: `providePrimeNG({ theme: { preset: Aura, options: {
darkModeSelector: 'system', cssLayer: { name: 'primeng', order:
'theme, base, primeng' } } }, ripple: false })` — the CSS layer order lets
  Tailwind utilities override component defaults without `!important`.
- Templates use Tailwind utilities for layout (`grid grid-cols-[var(--thumb-size)_1fr] gap-3`);
  a component keeps an SCSS file only for `contain: strict`, grid areas
  and what utilities cannot express. `prettier-plugin-tailwindcss` orders
  the classes.
- Row: `h-[var(--row-height)]`, text clamped with `line-clamp-2`.
- `motion-reduce:` variants (and `prefers-reduced-motion` in SCSS where
  needed) disable the progress and state transitions.

## File structure

Files that appear or change — the PR breakdown unit:

```
apps/web/
├── angular.json                                   # bootstrap sets schematics; budgets: initial warn 600 kB / error 700 kB raw (see HANDOFF → Deviations, 2026-12-03)
├── package.json                                   # + primeng @primeuix/themes primeicons @angular/cdk @ngrx/{store,effects,entity,store-devtools} zod; dev: tailwindcss @tailwindcss/postcss tailwindcss-primeui prettier-plugin-tailwindcss @ngrx/eslint-plugin @playwright/test
├── eslint.config.mjs                              # + @ngrx/eslint-plugin recommended
├── playwright.config.ts                           # e2e against `ng serve`, NASA mocked with page.route
├── playwright.perf.config.ts                      # measurements against the production configuration
├── e2e/perf/scrolling.perf-spec.ts                # frame timing, time to first results
├── e2e/fixtures/nasa.ts                          # deterministic NASA mock
├── .postcssrc.json                                # { "plugins": { "/postcss": {} } }
├── e2e/search.e2e-spec.ts
└── src/
    ├── index.html                                 # <link rel="preconnect"> to images-api.nasa.gov and images-assets.nasa.gov
    ├── environments/environment.ts                # nasaApiBaseUrl (also environment.development.ts)
    ├── styles.scss                                # Material 3 theme after Aura (ADR-0005): mat.theme + overrides
    ├── styles/_theme-colors.scss                  # generated palettes (emerald primary, slate neutrals)
    ├── styles.css                                 #  "tailwindcss";  tokens;  inline → --mat-sys-*
    ├── test-setup.ts                              # jsdom stubs: Element.scrollTo, ResizeObserver
    └── app/
        ├── app.config.ts                          # provideZonelessChangeDetection (default), provideRouter, provideHttpClient(withFetch(), withInterceptors([retry, cache, error])), provideStore({}, { runtimeChecks }), provideEffects(), provideStoreDevtools({ maxAge: 50, logOnly: !isDevMode() }), SEARCH_CONFIG, NASA_API_BASE_URL, providePrimeNG(Aura, darkModeSelector: 'system', ripple: false)
        ├── app.routes.ts                          # '' → 'search', 'search' → loadChildren SEARCH_ROUTES
        ├── app.component.{ts,html,scss}           # shell: header + <router-outlet>
        ├── core/
        │   ├── config/nasa-api-base-url.token.ts  # NASA_API_BASE_URL
        │   ├── config/search-config.token.ts      # SEARCH_CONFIG + DEFAULT_SEARCH_CONFIG
        │   ├── error/app-error.ts                 # AppError { code; message; cause? }
        │   └── http/
        │       ├── http-context.tokens.ts         # CACHE_POLICY, RETRY_POLICY HttpContextTokens
        │       ├── lru-cache.ts (+ .spec.ts)      # grouped LRU with TTL — pure, no Angular
│       ├── http-cache.ts                  # HttpResponseCache: the LRU + the in-flight map
│       ├── interceptors.integration.spec.ts # retry → cache → error as wired, two callers
        │       ├── cache.interceptor.ts (+ .spec.ts)   # FR-014, FR-015: GET only, group LRU, in-flight share
        │       ├── retry.interceptor.ts (+ .spec.ts)   # FR-017: retry on 0/429/5xx with delays
        │       └── error.interceptor.ts (+ .spec.ts)   # HttpErrorResponse → AppError
        ├── shared/
        │   ├── ui/async-state/async-state.component.ts (+ .spec.ts)
        │   ├── directives/preconnect-on-focus.directive.ts (+ .spec.ts)  # SC-001: re-adds the API preconnect on focus / a stale keystroke
        │   └── index.ts
        └── features/search/
            ├── index.ts                           # SEARCH_ROUTES, searchActions (searchSucceeded, resultActivated), SearchResult, normalisePhrase
            ├── search.routes.ts
            ├── data/
            │   ├── search.models.ts               # SearchResult
            │   ├── phrase.ts (+ .spec.ts)         # normalisePhrase — FR-002
            │   ├── nasa-images.schemas.ts         # Zod schemas for the NASA response
            │   ├── nasa-images.mapper.ts (+ .spec.ts)  # toSearchResult: variant preference, encodeURI, host allow-list
            │   └── nasa-images.api.ts (+ .spec.ts)     # NasaImagesApi.search(phrase, page): Observable<SearchBatch>
            ├── state/
            │   ├── search.actions.ts
            │   ├── search.reducer.ts (+ .spec.ts) # searchFeature, adapter
            │   ├── search.selectors.ts (+ .spec.ts)
            │   └── search.effects.ts (+ .spec.ts) # marble tests for the typeahead and load effects
            ├── pages/search/
            │   ├── search.page.ts (+ .spec.ts)
            │   ├── search.page.html
            │   └── search.page.scss
            └── components/
                ├── search-box/search-box.component.{ts,html,scss} (+ .spec.ts)
                ├── result-list/result-list.component.{ts,html,scss} (+ .spec.ts)
                ├── result-row/result-row.component.{ts,html,scss} (+ .spec.ts)
                └── list-tail/list-tail.component.{ts,html,scss} (+ .spec.ts)
```

Preceding step (own task, own commit): `bash scripts/bootstrap.sh
--name <name>` on Node 24 scaffolds `apps/web` and `apps/api`, then
`apps/web/CLAUDE.md` → Structure and Layers are rewritten for NgRx
(ADR-0002). The script no longer touches git (its `git init` step was
removed on 2026-12-03, owner: "delete it"); the repository is initialised
when the owner lifts the git decision.

## Configuration

| Variable         | App | Description                                  | Required | Default                       |
| ---------------- | --- | -------------------------------------------- | -------- | ----------------------------- |
| `nasaApiBaseUrl` | web | `environment.ts` → `NASA_API_BASE_URL` token | yes      | `https://images-api.nasa.gov` |
| Node             | —   | `.nvmrc` = 24; Angular 22 refuses Node 20    | yes      | —                             |

No secrets: the NASA API needs no key. Nothing is read from `process.env`
in the web app.

## Edge cases & security

- **Input limits.** `maxlength="100"` on the field and `slice(0, 100)` in
  `normalisePhrase`; the hint under the field names the limit when it is
  hit (spec Edge Cases). Below 2 characters → `too-short`, no request.
- **Whitespace-only input** normalises to `''` → `inputCleared` → `idle`.
- **Stale answers.** `switchMap` + `withFetch()` abort the previous request;
  the reducer ignores `batchLoaded` for a non-current phrase. Covered by an
  effect marble test and a reducer test.
- **Double `loadMore`.** Reducer sets `tail: loading` once; the load effect
  uses `exhaustMap` and also filters on `tail.kind !== 'idle'`. A fast
  scroll produces one request (SC-005).
- **Identical concurrent GETs** (two tabs of the same page, or a retry
  racing a prefetch) share one in-flight observable in `cache.interceptor`
  (`shareReplay(1)` per key, removed on completion).
- **Cache bounds.** Grouped LRU: ≤ 50 groups (phrases), each group holds
  its pages; TTL 5 min per entry; group eviction on insert. Only `GET` with
  a `CACHE_POLICY` context is cached, so the interceptor is opt-in.
- **Retry scope.** Only requests with `RETRY_POLICY`, only status `0`,
  `429`, `5xx`; delays `[500, 1500]`; a retry resets on a new phrase
  because the subscription is abandoned.
- **Browse cap.** `tail: capped` is computed from `nextPage` so the app
  never asks the API for page 201 of 50; the API's cap answer is still
  mapped (`request.rejected`) in case the API changes.
- **Total drift between batches.** `addMany` ignores duplicate ids; `total`
  is replaced by the latest `total_hits`; `end` is recomputed each batch.
- **Untrusted URLs.** The mapper accepts only `https://images-assets.nasa.gov/`
  hrefs; anything else becomes `null` → placeholder. `encodeURI` fixes the
  spaces. Titles render through interpolation only (no `innerHTML`).
- **Schema failure** (`response.invalid`) is logged through the global
  `ErrorHandler` with the phrase and page, never with the raw body in the
  UI; the user sees "Something is wrong with the data source".
- **Thumbnail failure** → the row swaps to the placeholder; no retry storm.
- **Scroll restore** (FR-021): `scrollIndexSaved` on `DestroyRef`; the page
  calls `scrollToIndex(scrollIndex)` after the first render when `ready`.
- **Reduced motion**: no animated state transitions under
  `prefers-reduced-motion`.
- **Logging**: `console` only through the `ErrorHandler` in development;
  nothing is sent anywhere.

## Verification

- **Unit (Vitest):**
  - `phrase.spec.ts` — FR-002: trim, collapse, lower-case, slice at 100.
  - `nasa-images.mapper.spec.ts` — FR-016, FR-022, FR-023: variant
    preference, missing dims → `null`, spaces encoded, foreign host
    rejected, missing preview → placeholder.
  - `nasa-images.api.spec.ts` — FR-008: query string, `HttpContext`
    policies set, schema failure → `response.invalid`.
  - `lru-cache.spec.ts`, `cache.interceptor.spec.ts` — FR-014, FR-015:
    hit within TTL, miss after TTL, 51st phrase evicts the LRU one,
    identical in-flight requests share one response, non-GET untouched.
  - `retry.interceptor.spec.ts` — FR-017: 0/429/5xx retried with the
    configured delays (fake timers), 4xx not retried, gives up after 2.
  - `error.interceptor.spec.ts` — FR-018: every mapping row above.
  - `search.reducer.spec.ts` — FR-004–FR-006, FR-008–FR-011, FR-021: every
    transition of the union, stale `batchLoaded` ignored, `end` / `capped`
    computation, duplicate ids ignored.
  - `search.effects.spec.ts` (marbles) — FR-001, FR-003, FR-005, FR-007,
    FR-009: one request for a 10-character burst, previous request
    abandoned on a new phrase, `immediate` bypasses the pause, no
    `loadMore` request while `tail` is loading, `searchSucceeded` only on
    page 1 with `total > 0`.
  - `search.selectors.spec.ts` — FR-010: counts, results order.
  - `search-box.component.spec.ts` — FR-001, FR-004, FR-024: emits on
    input, `maxlength`, Arrow Down output.
  - `result-list.component.spec.ts` — FR-009, FR-013, FR-023, FR-024:
    `loadMore` at the prefetch threshold, keyboard model,
    `aria-activedescendant`, Enter activates.
  - `result-row.component.spec.ts` — FR-016, FR-022: content, placeholder
    on error.
  - `list-tail.component.spec.ts` — FR-010, FR-011, FR-019: each tail.
  - `search.page.spec.ts` — FR-018–FR-021, FR-027: each page state with
    `provideMockStore`, retry dispatches, live region text.
- **e2e (Playwright, `apps/web/e2e/search.e2e-spec.ts`, NASA mocked with
  `page.route`):** SC-002 (type 10 chars → 1 request), SC-003 (cached
  phrase → 0 requests), SC-005 (scroll to row 1 000 → 20 requests, no
  duplicates), FR-018 states (offline, empty, 500 ×3 → error, retry),
  FR-011 cap message, SC-008 keyboard-only flow, an `axe` scan with no
  serious/critical violations (SC-007).
- **Performance evidence (SC-001, SC-004, SC-007):** Lighthouse mobile run
  on the page with results, frame timing from the Performance panel while
  scrolling 2 000 rows, recorded in the README's performance section.
- **Manual / QA:** `/qa docs/specs/search/typeahead-results/spec.md`

## As built

- The file structure above is the plan as approved, with PrimeNG; ADR-0005 replaced it with Angular Material and Tailwind (`src/styles.scss` for the Material theme, `src/styles.css` for Tailwind), and there is no `environment.development.ts` — the NASA base URL is an `InjectionToken` with a default. (2026-12-03)

Differences from the tree above, recorded as the code landed (docs/CLAUDE.md rule 10):

- `search.reducer.ts`: `createSearchReducer(config)` + `createFeatureSelector`; no `createFeature` (it cannot type a union state).
- `nasa-images.schemas.ts` uses `zod/mini`; the chainable build was 488 kB raw in the lazy chunk (T052).
- `core/theme/aura.preset.ts`: Aura trimmed to base + button, iconfield, inputtext, progressspinner (−92 kB raw initial); add an entry per new PrimeNG component. (Superseded: the file is gone with PrimeNG, ADR-0005.)
- `core/http/http-cache.ts` holds the LRU and the in-flight map for `cache.interceptor.ts`; `AppError` codes are `network.offline`, `network.unavailable`, `request.rejected`, `response.invalid`, `unknown`.
- `ListTailComponent` renders as a footer under the viewport, not inside it.
- `src/test-setup.ts` stubs `Element.scrollTo` for jsdom; `e2e/tsconfig.json` is referenced from `tsconfig.json`; `playwright.perf.config.ts` + `e2e/perf/` hold the measurements (`pnpm --filter web perf`).
- Live region = CDK `LiveAnnouncer` driven by the `announce` effect; the page has no region of its own.
- `core/logging/app-logger.ts` is the only console writer: the API warns when NASA items are dropped (phrase, page, count — no payload), the announce effect logs a failed announcement. Review finding, 2026-12-03.
- `SEARCH_CONFIG` has no production override on purpose: `DEFAULT_SEARCH_CONFIG` holds the agreed values; tests shrink them.
- `core/http/interceptors.integration.spec.ts` proves two de-duplicated callers retry a failed shared request once (review finding, 2026-12-03).
- 2026-12-03, ADR-0005: PrimeNG replaced by Angular Material themed after Aura (`src/styles.scss` + generated `src/styles/_theme-colors.scss`; Tailwind colour names mapped onto `--mat-sys-*` in `src/styles.css`); `core/theme/aura.preset.ts` and the PrimeNG packages are gone; icons are inline SVG. Initial bundle 373 kB raw / 100 kB transfer; Lighthouse mobile 100/100/100; scrolling 2 000 rows p95 17.3 ms.
- 2026-12-03, QA fixes (`.qa/reports/2026-12-03-1743-search-typeahead-results.md`): `cache.interceptor.ts` uses `share` with `resetOnRefCountZero: () => timer(0)` so a same-tick resubscribe joins the in-flight request (FR-015); the typeahead clears immediately and `loadFirstPage` takes until `inputCleared` (FR-006); `normalisePhrase` returns `''` for punctuation-only input; `ListTailComponent` is a fixed-height bar (FR-018); `ResultListComponent.enterFromField()` activates row 0 (FR-024) and the prefetch counts from the last visible row via `measureScrollOffset` + `getViewportSize` (FR-009); `SearchBoxComponent` shows a `mat-hint` at the limit (FR-004); `searchEmpty` carries `at`. SC-005 corrected to 21 requests.
- Domain boundaries are lint zones (`import-x/no-restricted-paths`, T084).
- QA re-test (`.qa/reports/2026-12-03-1815-search-typeahead-results-retest.md`): `loadFirstPage` and `loadNextPage` also take until `inputTooShort`; `announce` gates on `selectPhrase`; the reducer keeps `total >= loaded`. Open spec questions recorded in HANDOFF: whether punctuation counts toward the 2-character minimum (`a!` searches today).
- 2026-12-03, owner decision on the QA re-test SPEC-GAP ("Only letters and digits", FR-004 changed): `phrase.ts` gained `isTooShort(phrase, minLength)`, which counts only `\p{L}\p{N}` characters; the typeahead effect and `HistoryStorage.load()` use it instead of `phrase.length`. `normalisePhrase` is unchanged — "a!" is still the phrase "a!", the identity of a search and of a history entry — it simply never searches, and a remembered "a!" from before the change is dropped on load like any phrase under the minimum.
- Measured: initial 489 kB raw / 131 kB transfer; Lighthouse mobile 97 / 100 / 100; first results ≈ 835 ms with a 150 ms mocked round-trip; scrolling 2 000 rows p95 17.5 ms (vsync-bound, no dropped frame), 10 row nodes rendered. The cap (FR-011) is unit-tested only: an e2e would need 200 mocked pages.
- 2026-12-06, FR-028 (owner: "A «Page not found» page"): `features/search/pages/not-found/not-found.page.{ts,html}` (+ `.spec.ts`), exported as `NOT_FOUND_ROUTES` from the search domain and mounted by `app.routes.ts` as `{ path: '**' }`, the last child of the app's lazy parent — inside the sync providers, so the header's sign-out behaves there as on every page. It is the search domain's because it exists to lead back to search. The search routes now carry the title `NASA Image Search` (the one `index.html` has), so the title returns after a page with its own. `app.routes.server.ts` keeps `**` as `RenderMode.Client`: the page is never prebuilt (platform/prerender FR-004). The heading takes focus on render, so Tab goes next to "Go to search". e2e: `e2e/not-found.e2e-spec.ts` (`ng serve`) and `e2e/prebuilt/not-found.prebuilt-spec.ts` (the production build answering `/nope` with `index.csr.html`).

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0001](../../../adr/0001-file-names-keep-type-suffixes.md),
  [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md),
  [ADR-0003](../../../adr/0003-nasa-images-over-other-public-apis.md),
  [ADR-0004](../../../adr/0004-primeng-tailwind-over-angular-material.md)
- Downstream plans: `search/query-history` (listens to `searchSucceeded`,
  wraps `SearchBoxComponent` with suggestions, dispatches `inputChanged`
  with `immediate: true`), `annotations/polygon-editor` (listens to
  `resultActivated`, reads `SearchResult.image`)
