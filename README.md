# NASA Image Search

A reference implementation of a front-end take-home assignment, built to be
handed to interview candidates as the bar: search the NASA Image and Video
Library as you type, scroll tens of thousands of results in a virtual list,
open an image and annotate it with polygons. Every
feature has a spec, a plan and a task
list under [`docs/specs/`](docs/specs/README.md); every non-obvious choice is
an ADR in [`docs/adr/`](docs/adr/README.md); the work journal is
[`HANDOFF.md`](HANDOFF.md).

## Run it

```bash
nvm use                       # Node 24 (.nvmrc); pnpm >= 10
pnpm install
pnpm dev:web                  # http://localhost:4200
```

Quality gates:

```bash
pnpm verify                   # format + lint + typecheck + unit + e2e + build — the gate before "done"
pnpm --filter web test        # unit tests (Vitest, jsdom)
pnpm --filter web test:e2e    # browser tests (Playwright, NASA mocked, desktop + Pixel 7)
pnpm --filter web perf        # measurements: scroll frames, time to first results (production build)
pnpm --filter web test:e2e:prebuilt  # after a build: the prebuilt pages in the browser (in `pnpm verify`)
pnpm --filter web perf:first-page    # after a build: the first page on a throttled phone
pnpm --filter web test:e2e:pwa       # two production builds under the service worker (outside verify)
```

No API key, no backend and no licence key are needed: the web app talks to
`images-api.nasa.gov` directly ([ADR-0003](docs/adr/0003-nasa-images-over-other-public-apis.md))
and every dependency is MIT.

## Stack

| Part        | Choice                                                                                                                               | Why                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Framework   | Angular 22 — standalone, zoneless, signals, OnPush                                                                                   | the assignment                                                                       |
| State       | NgRx Store, Effects, Entity ([ADR-0002](docs/adr/0002-ngrx-store-over-signal-store.md))                                              | the assignment asks for actions, effects, reducers, selectors and the entity adapter |
| UI          | Angular Material 3 themed after Aura + Tailwind 4 ([ADR-0005](docs/adr/0005-angular-material-over-primeng-after-licence-change.md))  | MIT; the owner liked Aura's look; CDK for virtual scroll and accessibility helpers   |
| Data source | NASA Image and Video Library ([ADR-0003](docs/adr/0003-nasa-images-over-other-public-apis.md))                                       | no key, CORS, totals and page-based batches, image dimensions                        |
| Validation  | Zod (`zod/mini`) at the API boundary                                                                                                 | one malformed item never fails a batch; the classic build is 20× larger              |
| Rendering   | Build-time prerender of `/`, `/search`, `/privacy` with hydration ([ADR-0013](docs/adr/0013-build-time-prerender-with-hydration.md)) | the first page paints after one round trip on a slow phone; no server at run time    |
| Tests       | Vitest + Angular TestBed, Playwright, axe                                                                                            | every FR has a test that names it                                                    |

## What is built

Tier 1 — the assignment, no backend:

| Feature                                                                       | State                                                                     |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| [`search/typeahead-results`](docs/specs/search/typeahead-results/spec.md)     | implemented — 171 unit tests, 28 browser tests, QA-tested, measured below |
| [`search/query-history`](docs/specs/search/query-history/spec.md)             | implemented, QA-tested (3 rounds, 4 bugs fixed)                           |
| [`annotations/polygon-editor`](docs/specs/annotations/polygon-editor/spec.md) | implemented — unit and browser tests on desktop and a phone, QA next      |

Tier 2 (accounts and per-user sync through `apps/api`) and tier 3 (PWA,
URL sync, image proxy, deploy) follow; the order is in `HANDOFF.md`.

### How the typeahead is built

- **One stream** (`search.effects.ts`): normalise → 300 ms pause →
  `distinctUntilChanged` → clear / too short / request. Page 1 loads with
  `switchMap` and `HttpClient` on `fetch`, so a newer phrase really aborts
  the older request; later pages with `exhaustMap`, gated by the reducer.
- **Three interceptors** (`core/http/`): `retry` (500 ms, 1 500 ms, only
  for status 0 / 429 / 5xx), `cache` (phrase-grouped LRU with TTL, identical
  in-flight requests share one call), `error` (every failure becomes one
  `AppError` with a stable code).
- **One state union** per view (`idle | too-short | loading | error | empty
| ready`) with the ready list in an entity collection and a tail of its
  own, so a failed later page keeps the rows.
- **Virtual list** on the CDK viewport with fixed-height rows; the viewport
  is the listbox and points at the active row with `aria-activedescendant`,
  so recycled row nodes never lose the keyboard.

### How the query history is built

- **Only meaningful queries**: the history listens to `searchSucceeded` —
  a phrase enters it when a search completed with matches, never while
  typing. A phrase that merely extends the one just remembered within 10 s
  ("moo" → "moon") replaces it, so half-typed words do not pile up.
- **Entity collection** (`@ngrx/entity`, keyed by the normalised phrase)
  with use count, opened-image count and last use; 100 entries, least
  recently _used_ evicted; written to `localStorage` once per 250 ms burst
  and validated with Zod on the way back in — one corrupt entry is dropped,
  not the history.
- **Word breakdown** (`suggest.ts`, pure): phrases are split into words
  once in a memoised selector; every typed word must prefix a distinct
  phrase word, in any order ("ro ma" → "mars rover"); exact match first,
  then weight, then recency; the matched parts come back as segments for
  `<mark>`. 100 entries × 20 keystrokes stay well under 50 ms per call.
- **Combobox** on Angular Material's autocomplete around the same field:
  the panel owns Arrow Up/Down, Enter and Escape while it shows something,
  Arrow Down still reaches the results when it does not; Shift+Delete
  forgets the highlighted phrase; a pick searches at once with no pause.
  Clearing everything goes through a confirm dialog opened by an effect,
  never by the page.

### How the polygon editor is built

- **Image pixels plus a frame** are the coordinate system: vertices never
  depend on the window, one uniform scale maps them to the screen, so a
  resize, a phone or a turned polygon on a non-square picture need no
  special code. A different natural size of the picture rescales the
  stored polygons once (`frameMeasured`).
- **Rotation is an angle around the area centroid**, stored next to
  unrotated vertices, so moving and turning commute and the centre never
  drifts.
- **Gestures are a pure state machine** (`interaction.ts`): the draft, the
  drag, the turn and the keyboard nudge live in the canvas component;
  only a finished gesture reaches the store, as one action.
- **The picture is a plain `img`** (NASA sends no CORS headers, so a canvas
  must never draw it); a transparent canvas over it draws only the
  polygons, one frame per burst of changes, at the device pixel ratio, with
  one cached `Path2D` per stored polygon.
- **The editor is a lazy chunk** (20 kB) opened by an effect; the feature
  state is provided with the `/search` route, so nothing of it is in the
  initial bundle.

## Performance (measured 2026-12-03, production build)

| Measure                                                | Result                                                                                                                         |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Initial bundle                                         | 376 kB raw / 101 kB transfer (budget: warn 600, error 700) — unchanged by query history, whose state lives on the search route |
| Lazy chunks                                            | search domain (routes, effects, API, history, dialog) 233 kB raw / 52 kB; search page 159 kB / 32 kB                           |
| Lighthouse mobile, `/search`                           | performance 100 · accessibility 100 · best practices 100                                                                       |
| FCP / LCP / TBT / CLS (simulated mobile)               | 0.6 s / 0.6 s / 60 ms / 0                                                                                                      |
| First results after the user stops typing (150 ms API) | ≈ 840 ms (300 ms pause + round-trip + render) — SC-001 < 1 s                                                                   |
| Scrolling 2 000 loaded rows (`pnpm --filter web perf`) | p50 16.7 ms, p95 17.3 ms, max 17.8 ms — no dropped frame; 10 row nodes in the DOM                                              |
| Requests for a 10-character burst                      | 1 (e2e SC-002)                                                                                                                 |
| Requests down to row 1 000                             | 21 — 20 batches plus the prefetch FR-009 requires, none twice (e2e SC-005)                                                     |
| Dragging / turning 20 polygons of 50 vertices          | p95 17.8 / 17.1 ms, max 18.4 ms — no dropped frame at 60 Hz (`pnpm --filter web perf`, polygon editor SC-004)                  |

Frame times come from `requestAnimationFrame` deltas and are bound by the
60 Hz refresh (16.7 ms); a dropped frame would show as ≥ 33 ms.

### First page on a slow phone (`platform/prerender`, measured 2026-12-05)

The audit's profile: Pixel 7, 4× CPU, slow 4G (562.5 ms round trip,
1.47 Mbps), empty cache, NASA answering in 700 ms, the account API
unreachable; median of 5 (`pnpm --filter web perf:first-page`). The same
commit is built with prerender (`pnpm build`) and without
(`pnpm --filter web build:csr`).

| Measure (target)                         | Prerendered `/`                                                  | Same commit, client only  |
| ---------------------------------------- | ---------------------------------------------------------------- | ------------------------- |
| Largest paint (≤ 1.8 s)                  | **0.74 s** — 1 round, 12.8 kB before it                          | 2.84 s — 2 rounds, 236 kB |
| Usable (≤ 3.0 s, ≤ 5 % over client only) | **2.82 s** (−0.4 %)                                              | 2.83 s                    |
| Layout shift until usable (≤ 0.02)       | **0**                                                            | 0                         |
| Shift caused by takeover (0)             | **0** — 0.0004 inside the account area, as it says "unavailable" | 0.0005                    |

Before prerender (2026-12-05, perf items 1–6): largest paint 2.80 s,
usable 2.80 s.

Around takeover on the same profile (`pnpm --filter web perf:takeover`, 20
attempts each): "moon" typed as soon as the field shows is kept 20/20,
searched once 20/20, focus never moved; a signed-in device never shows the
sign-in offer (0/20), and its email shows 14 ms before the client-only
build's (loads alternating between the two builds).

| Size                                           | Before prerender (`main` 61bdaa0)        | With prerender                                                           |
| ---------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------ |
| Initial bundle (budget warn 600, error 700 kB) | 433.8 kB raw / 114.8 kB transfer         | 446.8 kB raw / 120.2 kB transfer (hydration; Material's spinner left it) |
| `/` and `/search`                              | `index.html` 17.2 kB raw / 3.0 kB brotli | 95.5 kB raw / 12.8 kB brotli each (inline critical CSS)                  |
| `/privacy`                                     | (same `index.html`)                      | 31.0 kB raw / 7.4 kB brotli                                              |
| Any other address (`index.csr.html`)           | —                                        | 19.0 kB raw / 3.8 kB brotli                                              |

### On the device (`platform/pwa`, measured 2026-12-06)

The same throttled phone profile, Chromium, after one complete visit; the
worker answers every navigation with `index.csr.html`, so a start from the
device draws the app itself (owner, 2026-12-06). Medians of 5
(`e2e/pwa/measure.pwa-spec.ts`, in `pnpm --filter web test:e2e:pwa`).

| Measure (target)                                            | Measured                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Repeat visit, field accepts typing (SC-001: ≤ 1 s)          | **0.34 s**, no app file from the network                                                           |
| Offline start, history suggested (SC-003: ≤ 2 s)            | **0.33 s**; unthrottled, 20/20 starts across restarts in Chromium, Firefox and WebKit, all < 0.2 s |
| First visit usable vs `main` (SC-002: ≤ +5 %)               | **2.80 s** vs 2.68 s on `main` b3b7427 (+4.4 %); largest paint 0.70 s on both                      |
| First visit performance score (SC-002: ≥ 90)                | not measured here — Lighthouse needs the owner's run, as for prerender T833                        |
| Offline: saved results / saved image with polygons (SC-004) | 30–35 ms (≤ 100 ms) / 93–97 ms (≤ 500 ms), unthrottled                                             |

The initial bundle grows 419.3 → 428.9 kB raw with the worker's client and
the deferred shell blocks.

Two measured cuts worth copying: `zod/mini` instead of the chainable Zod
build took the data chunk from 444 kB to 34 kB raw, and moving from PrimeNG
(whose preset carries tokens for every component) to a Material theme
generated from two seed colours took the initial bundle from 489 kB to
373 kB raw.

## Layout and conventions

The rules of the repository are in [`CLAUDE.md`](CLAUDE.md) (everywhere),
[`apps/web/CLAUDE.md`](apps/web/CLAUDE.md) and
[`apps/api/CLAUDE.md`](apps/api/CLAUDE.md) (per app) and
[`docs/CLAUDE.md`](docs/CLAUDE.md) (documents). In short: domain-driven
folders with one public `index.ts` each (enforced by ESLint import zones),
thin routes and controllers, every
async view with loading / error / empty states, FR-named tests, spec → plan
→ tasks → implement → verify → review → QA for every feature.
