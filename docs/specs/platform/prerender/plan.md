---
spec: ./spec.md
tasks: ./tasks.md
status: Implemented
owner: '@reddnick'
created: 2026-12-05
updated: 2026-12-06
related-adrs: [ADR-0002, ADR-0005, ADR-0007, ADR-0013]
---

# Plan: Prerender

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

Written on `docs/prerender-spec` with `perf/lcp-waterfall` and
`feat/sync-user-data` merged in (owner, 2026-12-05: "Prerender plan
now"), so it maps onto the build and routes those two branches leave:
the modulepreload post-build step, `LazyDialog`, the lazy parent route
around every page and sync's start-up. Grounded in the installed
`@angular/build` 22.3.0 and `@angular/core` / `@angular/platform-browser`
22.3.2; `@angular/ssr` 22.3.0 and `@angular/platform-server` 22.3.2 were
added by T801, with the API names below unchanged.

## Decisions (owner, 2026-12-05)

The owner answered the five questions of the first draft and chose the
recommended option each time (`HANDOFF.md` → Decisions, 2026-12-05). The
sections below follow these answers; [ADR-0013](../../../adr/0013-build-time-prerender-with-hydration.md)
records Q1 and Q2.

- **Q1 — How the pages are built: Angular's build-time prerender with
  hydration.** Owner: "Angular prerender + hydration (Recommended)". The
  application builder in `outputMode: "static"`, with a server entry and
  server routes: `RenderMode.Prerender` for the two pages,
  `RenderMode.Client` for the rest. It adds `@angular/ssr` and
  `@angular/platform-server`, which run at build time only. → «Build and
  server rendering». Not chosen:
  - Angular's app shell, which redraws the page at takeover (breaks FR-008
    and FR-010) and holds one shell, not the privacy policy (FR-002);
  - our own post-build snapshot, which has no hydration data, so it fails
    the same way;
  - rendering per request on a server, which the spec's Out of Scope
    excludes.
- **Q2 — Hydration: Angular 22's defaults without the HTTP transfer
  cache.** Owner: "v22 defaults without the transfer cache (Recommended)".
  `provideClientHydration(withNoHttpTransferCache())`: full hydration,
  with incremental hydration and its event replay as v22 ships them, and
  no `hydrate` triggers. → «Build and server rendering», «Takeover». Not
  chosen:
  - `withNoIncrementalHydration()` (no event replay);
  - `@defer (hydrate on …)` around parts of the page. This stays the last
    tuning step if T831 misses SC-002 (T834).
- **Q3 — Browser-only start-up code: server-only providers.** Owner:
  "Server providers (Recommended)". `app.config.server.ts` adds three
  providers, and feature code keeps its existing "no window" guards.
  → «Start-up code on the server». The three providers:
  - `ACCOUNT_SERVER_PROVIDERS`: the session check never answers on the
    server;
  - a core interceptor that refuses every request;
  - a server `ErrorHandler` that fails the build.

  Not chosen: `isPlatformBrowser` checks inside each start-up effect, or
  both.

- **Q4 — The root address and `/search`: both addresses, the same page.**
  Owner: "Both addresses — the same page (Recommended)". `/` and
  `/search` both draw the search page and are both prebuilt. The address
  stays as opened, so `/` no longer becomes `/search`; sign-in still
  returns to `/search`. → «Routes». Not chosen:
  - `/` as the only address, with `/search` a prebuilt redirect page (one
    more round trip for old links);
  - rewriting the address to `/search` after takeover.
- **Q5 — The "Clear history" button: space reserved from the first
  paint.** Owner: "Reserve the space from the first frame (Recommended)". An
  icon-sized slot beside the field for everyone. The slot is empty without
  a history, and the visible label becomes the accessible name only, so
  the field never changes size at takeover. → «Takeover». Not chosen:
  - the button inside the field's trailing end, next to the browser's own
    clear-text button;
  - keeping today's button and amending FR-008 to let the field narrow at
    takeover.

## Summary

| FRs                    | Code area                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| FR-001–FR-004          | Build-time prerender (Q1) of `/`, `/search` (Q4) and `/privacy`; every other route client-only                     |
| FR-005, FR-014         | Server-only providers (Q3); HTTP transfer cache off; a post-build check of the delivered HTML                      |
| FR-006, FR-007         | Unchanged CSS colour scheme, critical CSS inlined by the builder, no web font                                      |
| FR-008–FR-011          | Hydration (Q2); the search field adopts what the user typed; focus guards; clear-history slot (Q5)                 |
| FR-012, FR-016         | Preloads revisited for the prebuilt pages; start-up order unchanged; measured against a CSR build                  |
| FR-013, FR-017, FR-018 | An inline start-up script in `index.html` (watchdog, one reload); `<noscript>` in the list area                    |
| FR-015                 | Suggestions stay a CDK overlay; the sync indicator stays a deferred block in the account area                      |
| FR-019                 | Built by `platform/pwa`: the worker answers navigations with `index.csr.html`; see «Interaction with platform/pwa» |
| FR-020                 | Existing unit and e2e suites run unchanged, now through server rendering and hydration                             |

The build stays static: `pnpm build` writes HTML files and the same hashed
scripts as today. There is no server at run time, no API change and no
persisted data (FR-005).
[ADR-0013](../../../adr/0013-build-time-prerender-with-hydration.md)
records Q1 and Q2.

## Measurement profile (SC-001–SC-003)

Copied from the 2026-12-04 audit, as built in
`apps/web/e2e/perf/first-page.perf-spec.ts`:

- Pixel 7 device profile (viewport, DPR, user agent), 4× CPU throttling
  through CDP.
- "Slow 4G": 562.5 ms latency, 1 474.56 kbit/s down, 675 kbit/s up
  (`Network.emulateNetworkConditions`).
- A fresh browser per run, so the cache is empty. NASA is mocked with a
  700 ms answer, and the account API is unreachable (the socket closes).
- The production build is served by `e2e/perf/serve-dist.mts`: HTTPS,
  HTTP/2, brotli 11, hashed files immutable, HTML `no-cache`.
- Median of 5 runs.
- Baseline 2026-12-05 (after perf items 1–6, `perf/lcp-waterfall`): LCP
  2 804 ms, usable 2 796 ms, CLS 0.

Targets (owner, 2026-12-04, Q6 A): **LCP ≤ 1.8 s**, **usable ≤ 3.0 s and
≤ 5 % later than the same commit built without prerender**, **CLS ≤ 0.02
until usable, 0 caused by takeover**.

What changes for the measurement (T830):

- "Usable" can no longer be "the search input exists": the prebuilt page
  has it before any script runs. Both builds instead set
  `<html data-app-ready>` once the first routed page is drawn (`core/lifecycle/takeover.ts`),
  and the probe waits for that attribute.
- The baseline is the same commit built with the `csr` configuration
  (server rendering off), so SC-002 compares like with like.

Why LCP can reach 1.8 s: on this profile every request costs at least
562.5 ms. The prebuilt page paints after one round trip if its critical
CSS is inline, which the builder does by default
(`optimization.styles.inlineCritical`). A render-blocking stylesheet would
add a second round trip of about 0.6 s. T831 measures with it on, and with
it off if CLS suffers when the full stylesheet arrives (T834).

## Data model

None. No entity is added and nothing is persisted. The prebuilt pages are
build output and carry no visitor data (FR-005).

## API contract

None. The API is untouched. The account API is never called while pages
are built (Q3, FR-005, FR-014).

## Web

### Build and server rendering — FR-001, FR-002, FR-004

- `pnpm --filter web add @angular/ssr@22.3.0 @angular/platform-server@22.3.2`
  (pinned to the installed `@angular/build` and `@angular/core`). These are
  runtime dependencies by Angular's convention, but nothing of them reaches
  the browser bundle. Check the exact API names below against the installed
  packages first (T801).
- `angular.json` → `build.options`:
  - `"server": "src/main.server.ts"` and `"outputMode": "static"`. In
    `@angular/build` 22.3.0 this combination prerenders the routes the
    server routes mark `Prerender` and fails the build on a `Server` route
    (`utils/server-rendering/prerender.js`).
  - These go in the base options, not `production` only: `ng serve` then
    renders through the server too, so the existing e2e suites (FR-020)
    exercise hydration. The `csr` configuration
    (`"server": false, "ssr": false, "prerender": false`, T830; built by
    `pnpm --filter web build:csr`, which writes a client `index.html` and
    its preloads, without the page checks)
    builds the baseline without prerender.
- Output (`dist/web/browser/`, directory format):

  | File                 | Address    | Render mode | FR             |
  | -------------------- | ---------- | ----------- | -------------- |
  | `index.html`         | `/`        | Prerender   | FR-001, FR-003 |
  | `search/index.html`  | `/search`  | Prerender   | FR-001, FR-003 |
  | `privacy/index.html` | `/privacy` | Prerender   | FR-002         |
  | `index.csr.html`     | any other  | Client      | FR-004         |

  When server rendering is on, the builder renames the client index to
  `index.csr.html` (`builders/application/options.js`, `INDEX_HTML_CSR`).
  Whatever serves the app must map addresses this way and send HTML with
  `no-cache` (FR-018). Today that is `serve-dist.mts` (T807); deployment
  is postponed.

- `src/main.server.ts`: `export default (context: BootstrapContext) =>
bootstrapApplication(AppComponent, config, context)`.
  `BootstrapContext` is in the installed `@angular/platform-browser`
  22.3.2.
- `src/app/app.routes.server.ts`: `ServerRoute[]` with `''`, `'search'`
  and `'privacy'` → `RenderMode.Prerender`, and `'**'` →
  `RenderMode.Client`. The sign-in and sign-up forms, `/account` and every
  unknown address stay client-only (FR-004).
- `src/app/app.config.server.ts`:
  `mergeApplicationConfig(appConfig, { providers: [provideServerRendering(withRoutes(serverRoutes)), …Q3] })`.
- `app.config.ts`: add `provideClientHydration(withNoHttpTransferCache())`
  (Q2). The transfer cache is on by default and would embed any
  GET made while rendering into the page, so it is turned off as a second
  line of defence for FR-005.

### Routes — FR-003

Today `''` has `redirectTo: 'search'`. In static output mode
`@angular/build` writes a redirect route as a `<meta http-equiv="refresh">`
page (`generateRedirectStaticPage`), which is the extra round trip FR-003
forbids. With Q4:

- `search.routes.ts`: `SEARCH_ROUTES` becomes one component-less parent
  that carries `provideState(SEARCH_FEATURE_KEY, …)` and
  `provideEffects(searchEffects)`, with two children, `''`
  (`pathMatch: 'full'`) and `'search'`, which both `loadComponent` the
  `SearchPage`. Both addresses share one feature state, so FR-021 of
  typeahead (state outlives the page) holds across them. Registering the
  state twice on two sibling routes would provide the effects twice.
- `app.routes.ts`: the lazy parent's children become
  `{ path: '', children: search.SEARCH_ROUTES }`, then `account` and
  `privacy` as today. The redirect goes. `scripts/preload-first-page.mts`
  keeps its entry list in step (T806).
- The header link stays `routerLink="/"`, and `DEFAULT_RETURN_URL` stays
  `/search`. `e2e/app.e2e-spec.ts` expected `/` → `/search` and changes
  with Q4 (T805). `e2e/account-area.e2e-spec.ts` only expects `/search`
  after an account is deleted, which goes to `DEFAULT_RETURN_URL`, so it
  stays as it is.

### Start-up code on the server — FR-005, FR-014

What runs while a page is built today, and what the plan does about it:

| Start-up code (file)                                                                                | Touches                                                      | On the server, unguarded                                                                                                                         | Plan                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkSession` on `ROOT_EFFECTS_INIT` (`features/account/state/account.effects.ts`)                 | `GET /api/v1/accounts/me` through the retry interceptor      | Fails (no API at build time), so the page would say "unavailable" instead of "checking" (FR-014). Retries hold the render as a pending HTTP task | `ACCOUNT_SERVER_PROVIDERS`: an `AccountApi` whose `me()` never answers (`NEVER`, no HTTP, no pending task); header stays `checking`                                                                           |
| Any other request made while rendering                                                              | HTTP                                                         | Would reach the network or the transfer cache                                                                                                    | Server-only `noNetworkInterceptor` (`core/http/`): refuses with `prerender.network-refused` and reports it to the server error handler, which fails the build even when the caller catches the refusal (T804) |
| `SYNC_GATE_PROVIDERS` initializer, `start` (`features/sync/index.ts`, `sync.effects.ts`)            | `localStorage` (sync meta, outbox) through `BrowserStorage`  | `BrowserStorage` resolves `defaultView?.localStorage ?? null` → memory only, empty                                                               | Covered by the existing guard; asserted by the HTML check (no sync wording)                                                                                                                                   |
| History and annotations `hydrate` effects                                                           | `localStorage`                                               | Empty, as above                                                                                                                                  | Existing guard; HTML check (no phrase, no "Clear history")                                                                                                                                                    |
| `SyncLeader` (`features/sync/data/sync-leader.ts`)                                                  | Web Locks (`this.view?.navigator.locks`), `BroadcastChannel` | `view?.navigator.locks` only guards a missing window. A partial server window without `navigator` would throw while the effects are created      | Confirmed on the first build (T804): the server window has a `navigator` without `locks`, and no `BroadcastChannel`, so the existing guards hold; no change                                                   |
| `NETWORK_ONLINE` (`core/lifecycle/online.token.ts`)                                                 | `view.navigator.onLine`                                      | Same partial-window question                                                                                                                     | T804: `navigator.onLine` is `undefined` on the server, which does not throw; only sync reads it, and sync never starts while the session is unknown; no change                                                |
| `PAGE_LEAVE`, `PAGE_RETURN`, `PAGE_VISIBLE`, `PAGE_RELOAD`, `WHEN_IDLE`, `IdGenerator`, `SyncClock` | Window events, `requestIdleCallback`, `crypto`               | Already return `NEVER` / no-op / fallback without a window                                                                                       | None                                                                                                                                                                                                          |
| `afterNextRender` work (search box focus, `LazyDialog.prefetchWhenIdle`, privacy heading focus)     | Focus, idle prefetch                                         | Not run on the server                                                                                                                            | Runs at takeover. Guarded for FR-011 and FR-008 (see «Takeover»)                                                                                                                                              |
| `LiveAnnouncer` (search box)                                                                        | Appends a live region to `<body>`                            | Serialised into the page; the CDK removes the stale one on the client                                                                            | None. The hydration e2e asserts no `NG05xx` console errors                                                                                                                                                    |
| `@defer` blocks (sync indicator `when … !== 'checking'`; account menu panel)                        | —                                                            | The server renders the placeholder (none for sync; the "Checking sign-in" button for the account)                                                | Wanted (FR-014, FR-015)                                                                                                                                                                                       |

`app.config.server.ts` (Q3) adds `ACCOUNT_SERVER_PROVIDERS` (exported
from `features/account/index.ts`, so no deep import),
`withInterceptors([noNetworkInterceptor])` (a second `provideHttpClient(withFetch(), …)`, whose
interceptor list is added to the browser's) and a `ServerErrorHandler`
(`core/error/server-error-handler.ts`). The handler logs the error,
destroys the application and rethrows (T804). Rethrowing alone fails the
render only when Angular itself reported the error (a component, a
navigation). An error reported from inside an observable that the caller
then catches would be swallowed: the session check's `catchError` turned
the refusal into "unavailable" and the build passed. Destroying the
application makes the builder get no page for the route, so the build
stops with the logged error in every case. No
storage is written on the server: every write is behind a debounce or a
user action.

### Takeover — FR-008–FR-011, FR-020

Hydration keeps the DOM nodes the browser already shows. What would still
change the page at takeover, and the fix for each:

- **Typed text (FR-010).** `SearchBoxComponent` binds `[value]="value()"`.
  The first change detection after hydration writes the model's `''` into
  the native input and erases what was typed. And keystrokes can land
  between the page's constructor and that first pass, because zoneless
  change detection runs in a later task. The fix:
  - drop the `[value]` binding;
  - write the model into the native input from an `afterRenderEffect`,
    only when the two differ after the first render;
  - on the first render (`afterNextRender`), if the native input is not
    empty, `value.set(native)`, so the model adopts the DOM.

  Adopting emits `valueChange`, so the page dispatches
  `inputChanged({ raw, immediate: false })` once, through the usual pause
  and minimum length (typeahead FR-003, FR-004). The caret and selection
  are untouched because the value is never rewritten. A phrase restored by
  the store (typeahead FR-021, client navigation back to `/search`) still
  reaches an empty field through the effect. With Q2, a replayed
  `input` event sets the same value. `distinctUntilChanged` after the
  debounce in `search.effects.ts` keeps it to one search (SC-006).

- **Focus (FR-011).**
  - The prebuilt input carries `autofocus`, so it is focused at first paint
    before any script runs. A lint exception for
    `@angular-eslint/template/no-autofocus` names typeahead User Story 1.
    It is an `eslint-disable` / `eslint-enable` pair around the one
    `<input>`: the rule reports the attribute's own line, inside the tag,
    where no comment can go (T811).
  - `SearchBoxComponent`'s `afterNextRender(() => this.focus())` becomes:
    focus only when `document.activeElement` is `<body>` or `null` — on the
    app's first page only (`isFirstPage` in `core/lifecycle/takeover.ts`:
    no `data-app-ready` yet, read when the component is created). A later
    page, drawn by a navigation inside the app, focuses the field as before,
    even when the header link that led there has focus (T822).
  - The focused look (QA 2026-12-06 BUG 1): Material marks a field focused
    only on a focus event, which a field focused by `autofocus` before
    any script never sends. A global rule in `src/styles.scss` gives an
    outlined field whose input has `:focus` Material's focused outline
    (the same tokens), so the prebuilt page looks focused from the first
    paint; and at takeover the search box dispatches a `focus` event on
    the field when its own `focusin` never came, so Material's input marks
    itself focused at once. A pixel comparison before and after takeover
    (light 1280 px, dark 360 px) proves it.
  - `autofocus` is rendered only while the page is built
    (`[attr.autofocus]`, `''` on the server, `null` in the browser). A field
    the browser draws after a navigation would otherwise be focused by the
    browser between its creation and its bindings, and the autocomplete and
    preconnect focus handlers would throw (seen in the e2e suite under
    `ng serve`).
  - If the field has focus at takeover (its own, or just given), the component sets
    `focused` to `true` (no `focusin` will come), so query-history's
    count announcements keep working. If the field is also empty, it opens
    the autocomplete panel, which today opens on that `focusin` (query
    history User Story 2 scenario 7; spec User Story 3 scenario 4).
- **Privacy page (FR-008).** `PrivacyPolicyPage` focuses its heading after
  render. On a prebuilt page that would scroll a reader back to the top.
  It becomes `focus({ preventScroll: true })`, and on the app's first page
  only when nothing else has focus; after a navigation inside the app it
  focuses the heading as before.
- **"Clear history" (FR-008, FR-015), Q5.** The
  search page's field row always holds a fixed icon-sized slot. The
  `@if (historyCount() > 0)` button renders inside it, and the visible
  "Clear history" label (shown `sm:` and up) becomes the accessible name
  only.
- **Hint and states.** The first client render sees the same state as the
  server (`status` idle, account `checking`, no results), so the hint is
  claimed as-is. When the suggestion panel opens it hides the hint
  (`suggestionsOpen`). That removes the last element of the section, which
  moves nothing.
- **Takeover mark.** `core/lifecycle/takeover.ts` exports
  `provideTakeoverMark()`, an environment initializer in `app.config.ts`.
  On the router's first `NavigationEnd` it runs `afterNextRender` and sets
  `data-app-ready` on `<html>` through `DOCUMENT`. A first navigation that
  errors never sets it, so the watchdog shows FR-013. The probe (T830)
  and the start-up script read the attribute.

### Account area — FR-009, FR-014, FR-015, FR-016

- The header is a fixed `h-14` row. The account area is its right-hand
  group (the deferred sync indicator and the account menu), `flex-1` with
  its content at the right end: it takes all the header space the title
  leaves, so its box is the same in every state at every width — the
  reserved space of FR-009 (QA 2026-12-06 BUG 3; before, it was `ml-auto`
  and grew or shrank with its content: 159.6 → 111.1 / 160.4 / 368 px at
  1280 px). A long email is cut inside it; the button's accessible name
  keeps the whole email. e2e compares the title's, the field's and the
  hint's boxes before takeover, after it and after the session is known
  (T823), and the area's own box from "checking" to each final state
  (`account-box.prebuilt-spec.ts`).
- The prebuilt header shows the account menu's `@placeholder` button in
  `checking`: disabled, "Checking sign-in", with a 16 px spinner
  (FR-014). No email, no sign-in offer. The spinner is an inline SVG with
  `role="progressbar"` (T827): Material's spinner host is focusable
  (`tabindex="-1"`), which axe reports as a focusable element nested in the
  button (`nested-interactive`, serious, SC-004).
- Personal state keeps today's start-up order. The session check still
  starts on `ROOT_EFFECTS_INIT` in the browser, so the email appears no
  later than without prerender (FR-016, SC-007). The sync indicator
  appears only after `checking` (its existing `@defer (when …)`).
  Suggestions are a CDK overlay (FR-015). The offline indicator belongs
  to `platform/pwa` (see below).

### Without scripts, failed loads and versions — FR-013, FR-017, FR-018

- **FR-017.** The search page's list area (after the `@switch`, so the
  client never recreates it) holds
  `<noscript class="…">Searching needs scripts to be enabled in your browser.</noscript>`.
  It is text only: with scripting on, the browser parses `<noscript>`
  content as one text node, and hydration expects a text node. Beasties'
  critical-CSS output already adds a `<noscript>` stylesheet link, so the
  page is styled without scripts. The privacy policy needs nothing: it is
  plain HTML with plain `href` links.
- **FR-013.** The same list area holds
  `<div data-app-load-failed hidden role="alert">` with "The app could not
  load" and a `<button type="button" data-app-reload>Reload</button>`. It
  is part of the Angular template, so hydration claims it. Hydration does
  not re-check the `hidden` attribute, so the script can toggle it. An
  inline script in `src/index.html`, ES2017, about 1.4 kB, plain DOM, runs
  before the app:
  - after 10 s, if `<html>` has no `data-app-ready`, it removes `hidden`;
  - a `MutationObserver` on `<html>` hides the message again once
    `data-app-ready` appears ("goes away by itself", 2026-12-05);
  - the button calls `location.reload()`.

  - at the same 10 s, on both prebuilt pages (FR-013, FR-014 changed
    2026-12-06, QA re-test SPEC-GAP), the account button still in
    "checking" gets `aria-label="Account: unavailable"`, its spinner
    `hidden` and its text node's value "Account unavailable". Only
    attributes and a text value change, never nodes, so an app that
    arrives later still hydrates the page; its first render writes its own
    label and text, and the script un-hides the spinner on `data-app-ready`.
    The privacy page has no load-failure message (FR-013 is the search
    page's only).

  The script is in `index.html`, so it is also in `index.csr.html`, where
  there is no message element and no prebuilt account button, and it does
  nothing.

- **FR-018.** The prebuilt HTML and the hashed scripts it names come from
  one build, so they match by construction. A mismatch happens only when
  an old HTML names files a newer deployment removed. The same inline
  script listens, in the capture phase, for `error` on same-origin
  `script[src]` and `link[rel=modulepreload]`. On the first one it reloads
  once, recording the failed `main` URL in `sessionStorage`
  (`prerender.reloaded-for`). On a second failure for the same `main`, or
  when `sessionStorage` throws, it does not reload: FR-013 shows after
  10 s. So the user gets a working page or a single reload, never a loop.
  The HTML must be served `no-cache`, as `serve-dist.mts` does.

### Preloads — FR-012

- `@angular/build` 22.3.0 gives the server manifest the browser metafile
  (`generateAngularServerAppManifest(…, browserMetafile, publicPath)`). Each
  prerendered route then gets `modulepreload` links for its lazy chunks.
  T806 checked the first build: they do not cover the first page. Angular
  maps a route to its chunks only through an inline `loadComponent` /
  `loadChildren` `import()`, so it never preloads the lazy parent's three
  domains (one `Promise.all` of imports), and `/search` and `/` got no
  link at all until `search.routes.ts` kept its two `import()`s inline;
  `/privacy` got two (the account domain and the policy). So
  `preload-first-page.mts` adds the missing ones to every HTML file of the
  build, by `PAGE_ENTRIES` in `first-page-preloads.mts`:
  - `index.html` and `search/index.html`: the lazy parent and the search
    page (12 chunks, 452 kB raw);
  - `privacy/index.html`: the lazy parent, the account domain and the
    policy (11 chunks, 224 kB raw), not the search page;
  - `index.csr.html`: what the client index preloaded before prerender
    (FR-004), as `index.html` still does in the `csr` build.

  A link Angular already wrote is not repeated, and an HTML file without
  entries fails the build.

- On a prebuilt page the links open the `<head>`, right after
  `<base href="/">`, with `main` first (T834; after `<base>` since QA
  2026-12-06 BUG 2: placed after the charset they came before `<base>`,
  resolved under `/search/` and `/privacy/`, 404ed and set off the
  one-time reload; relative hrefs after `<base>` match every other URL the
  build writes and survive a later base path). Its head is most of the file (about
  86 of 95 kB raw is the inline critical CSS), so links at the end of the
  body started `main` only once the whole page had arrived: the
  signed-in email then showed 15–30 ms after the client-only build's
  (SC-007, FR-016). From the head it shows 14 ms before it (alternating
  loads, twice), and the largest paint and "usable" do not change.
  `index.csr.html` and the `csr` build's `index.html` keep their links
  after `main` at the end of the body. This closes the "revisit" the spec's
  Assumptions ask for.

- The perf item 4 guard (no Material dialog code on the first page) is
  checked against every prebuilt page and `index.csr.html`.
- Hydration code lands in the initial bundle. T833 records the initial
  size before and after against the 600 / 700 kB budget.

## Interaction with platform/pwa — FR-019, SC-009 (not planned here)

The approved PWA plan (merged into `main`, not built) adds the Angular
service worker. Prerender ships first (owner, 2026-12-05: "Prerender
first, then PWA"), so the PWA change builds on these outputs:

1. **File list.** Its `ngsw-config.json` asset group lists `/index.html`.
   With prerender it must also list `/search/index.html`,
   `/privacy/index.html` and `/index.csr.html` (FR-019: a new version
   brings its own prebuilt pages).
2. **One index for every navigation.** The Angular service worker answers
   every navigation from a single `index` file. If that file is the
   prebuilt search page, then `/privacy` or `/account/sign-in` started
   from the worker would hydrate the wrong DOM (hydration mismatch). The
   builder's own comment points workers at `index.csr.html` instead.
   Owner, 2026-12-06: "A: index.csr.html for every address" — the worker
   answers every navigation with `index.csr.html`, so a start from the
   device draws the app; prebuilt pages serve pages that come from the
   network (FR-019 changed 2026-12-06).
3. **Initial preloads.** `index.preloadInitial` defaults to `false` when
   `serviceWorker` is set (`@angular/build` schema). Turning the worker on
   would silently drop the initial `modulepreload` links and regress
   SC-001 and SC-002 on a first visit. The PWA change should set it to
   `true` explicitly.
4. **Build steps.** The PWA plan wraps the build in `scripts/build.mjs`
   (`ng build --define`). The prerender post-build steps
   (`preload-first-page.mts`, `check-prebuilt-pages.mts`) must stay
   chained after it.

## File structure

```
apps/web/
├── angular.json                              # server + outputMode static (base); `csr` configuration
├── package.json                              # @angular/ssr, @angular/platform-server; build: + check-prebuilt-pages; build:csr; test:e2e:prebuilt; perf:takeover
├── playwright.prebuilt.config.ts             # new: the built output on :4401 via serve-dist
├── scripts/
│   ├── preload-first-page.mts                # every HTML file of the build; dialog guard on each
│   ├── first-page-preloads.mts (+ .spec.mts) # per-page entries (`PAGE_ENTRIES`, `preloadsByPage`)
│   ├── prebuilt-pages.mts (+ .spec.mts)      # new: pure checks of the delivered HTML
│   └── check-prebuilt-pages.mts              # new: runs them on dist/web/browser, fails the build
├── e2e/
│   ├── app.e2e-spec.ts                       # `/` keeps its address (Q4)
│   ├── perf/serve-dist.mts                   # per-path prebuilt files, index.csr.html for app routes, 404 for a missing asset; 127.0.0.1 only; optional folder (A/B)
│   ├── perf/first-page.perf-spec.ts          # usable = html[data-app-ready]; prerender vs csr build
│   ├── perf/takeover.perf-spec.ts            # new: SC-006, SC-007 on the throttled profile
│   ├── prebuilt/app-scripts.ts               # new: block or hold the app's scripts
│   ├── prebuilt/serve-dist.prebuilt-spec.ts  # new: the test server answers as a static host (review 2026-12-06)
│   └── prebuilt/*.prebuilt-spec.ts           # new: FR-001–FR-018 in the browser, built output
└── src/
    ├── index.html                            # inline start-up script (FR-013 watchdog, FR-018 one reload)
    ├── main.server.ts                        # new
    └── app/
        ├── app.config.ts                     # provideClientHydration(withNoHttpTransferCache()), provideTakeoverMark()
        ├── app.config.server.ts              # new: provideServerRendering(withRoutes(…)) + Q3 providers
        ├── app.routes.ts                     # '' and 'search' → search page (Q4)
        ├── app.routes.server.ts              # new: Prerender '', 'search', 'privacy'; Client '**'
        ├── core/lifecycle/takeover.ts (+ spec)          # new: provideTakeoverMark(), isFirstPage()
        ├── core/http/no-network.interceptor.ts (+ spec) # new, server only
        ├── core/error/server-error-handler.ts (+ spec)  # new, server only
        ├── features/account/index.ts         # + ACCOUNT_SERVER_PROVIDERS
        ├── features/account/data/account-server.api.ts (+ spec)  # new: me() never answers
        ├── features/account/components/account-menu/*.html  # the checking spinner as an inline SVG (T827)
        ├── features/account/pages/privacy-policy/privacy-policy.page.ts (+ spec)
        ├── features/search/search.routes.ts  # two addresses, one state
        ├── features/search/components/search-box/search-box.component.{ts,html} (+ spec)
        └── features/search/pages/search/search.page.{ts,html} (+ spec)
```

`apps/web/CLAUDE.md` gains the server files, the new Playwright config
and a rule: start-up code must render on the server without HTTP, storage
or a window, or be provided browser-only.

## Configuration

No environment variable. Build switches only:

| Setting                              | Where          | Value                          | Why                                                 |
| ------------------------------------ | -------------- | ------------------------------ | --------------------------------------------------- |
| `server`                             | build options  | `src/main.server.ts`           | FR-001, FR-002                                      |
| `outputMode`                         | build options  | `static`                       | Out of Scope: no run-time server                    |
| `optimization.styles.inlineCritical` | production     | default `true`; T834 may flip  | SC-001, SC-003                                      |
| `csr` configuration, `build:csr`     | configurations | server rendering off           | SC-002 baseline                                     |
| `test:e2e:prebuilt`                  | web scripts    | Playwright on the built output | FR-001–FR-018; added to root `verify` after `build` |

## Edge cases & security

- **Personal data in a prebuilt page (FR-005, SC-005).** Pages are built
  in a Node worker with no cookie, no storage and no network (Q3).
  `check-prebuilt-pages.mts` fails the build if a page contains:
  - an email pattern;
  - account-state wording other than the neutral "Checking sign-in"
    (FR-014 requires that one): "Sign in", "Sign up", "Your account",
    "Signed in", sync states;
  - a "Clear history" control;
  - an HTTP transfer-cache entry in the `ng-state` script.

  The privacy policy's prose talks about accounts and sync, so its scan
  covers the header only.

- **Typing, clearing or pasting before takeover** — the native field is
  adopted as it is: empty stays empty and is not searched, short gets the
  minimum-length hint, Enter does nothing (no form, no handler before
  takeover).
- **Clicking before takeover** — there are no rows. The header link is a
  real `href="/"`, and the account button is `disabled` while checking.
- **Reduced motion** — takeover animates nothing. The checking spinner
  (an inline SVG since T827) stops turning under reduced motion.
- **Screen readers** — `<title>`, the field's `aria-label` and the hint are
  in the HTML. Hydration does not re-insert them, so nothing is announced
  twice.
- **Private window / blocked storage** — the page is the same. The
  start-up script's `sessionStorage` access is wrapped and fails closed
  (no reload).
- **Account service down** — the page and takeover are unaffected. The
  header goes from "checking" to `auth/accounts`' unavailable state, as
  today.
- **NASA down** — the first search shows typeahead's error state, as
  today.
- **360 px** — the prebuilt page uses the same Tailwind layout. The
  clear-history slot (Q5) is icon-sized at every width.
- **A trailing slash** (`/search/`) — the directory format serves
  `search/index.html` for both. A host that redirects `/search` →
  `/search/` would cost a round trip, so `prerender.format: "file"` is the
  fallback for such a host (not needed for `serve-dist`).
- **Logging** — nothing new is logged in the browser. The server error
  handler prints render errors to the build log only.

## Verification

- **Unit (Vitest):**
  - `search-box.component.spec.ts`:
    - "FR-010: adopts text typed before takeover, with its selection";
    - "FR-011: leaves focus where the user moved it";
    - "FR-011: focuses the field when nothing has focus";
    - "query-history US2-7: opens the suggestions when focused and empty
      at takeover".
  - `search.page.spec.ts`:
    - "FR-010: a phrase typed before takeover is searched once";
    - "FR-017: the list area has the scripts message";
    - "FR-013: the load-failure message is hidden";
    - "FR-008: the clear-history slot keeps its size" (Q5).
  - `privacy-policy.page.spec.ts`: "FR-008: no focus or scroll change when
    the reader moved".
  - `takeover.spec.ts`: "FR-013: marks the document ready after the first
    page is drawn, never after a failed first navigation".
  - `no-network.interceptor.spec.ts`, `server-error-handler.spec.ts`,
    `account-server.api.spec.ts`: "FR-005", "FR-014".
- **Build checks (node:test, `scripts/*.spec.mts`, in `pnpm test`):**
  `prebuilt-pages.spec.mts` on fixture HTML — FR-001–FR-005, FR-007
  (no `@font-face`), FR-014, FR-017. FR-001 (changed 2026-12-06):
  `checkSearchPage` refuses a hint that still says "Results appear as you
  type" and requires the collapsed "Images with polygons" button
  (`aria-expanded="false"`, annotated-images FR-024, FR-025). `first-page-preloads.spec.mts` — the
  per-page entries.
- **Browser, built output (`pnpm --filter web test:e2e:prebuilt`):**
  - FR-001–FR-004 with the app's scripts blocked;
  - FR-006 in the dark scheme at first paint;
  - FR-008–FR-011 with `main` held back, then released;
  - FR-013 with `page.clock`;
  - FR-014 and FR-015 with the account mock signed in and out;
  - FR-017 with JavaScript disabled, in Chromium, Firefox and WebKit
    (SC-008; Edge is Chromium);
  - FR-018 with a page whose `main` 404s;
  - SC-004: axe on the page before takeover;
  - SC-005: byte-identical pages and the personal-data scan;
  - no `NG05xx` hydration errors in the console.
- **Regression (FR-020):** `pnpm --filter web test` and `test:e2e`
  (now rendered on the server by `ng serve`) unchanged, except the Q4
  address assertions.
- **Measurement (not gates):**
  - `perf:first-page` on the profile above, prerender against `csr`:
    SC-001, SC-002, SC-003;
  - `takeover.perf-spec.ts`: 20 typing attempts (SC-006) and 20 signed-in
    loads (SC-007);
  - Lighthouse mobile ≥ 90 on `/` (SC-004);
  - initial bundle and HTML sizes.

  Numbers go to `HANDOFF.md` and the README.

- **SC-009** — re-checked when `platform/pwa` ships (tasks «Open»).
- **QA:** `/qa docs/specs/platform/prerender/spec.md`.

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md)
  (effects that start on the server),
  [ADR-0005](../../../adr/0005-angular-material-over-primeng-after-licence-change.md)
  (Material components rendered on the server),
  [ADR-0007](../../../adr/0007-opaque-session-cookie-over-jwt.md) (why the
  session is unknown until the browser asks),
  [ADR-0013](../../../adr/0013-build-time-prerender-with-hydration.md)
  (build-time prerender with hydration)
- Interacts with: [`platform/pwa`](../pwa/spec.md) — plan Approved on
  `main`; built after this feature
