---
spec: ./spec.md
plan: ./plan.md
status: In progress
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-06
branch: feat/search-typeahead-results
---

# Tasks: Typeahead Results

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T020 normalisePhrase + tests — FR-002 · apps/web/src/app/features/search/data/phrase.ts — <hash> (web 6/6)`

From the spec's FRs — a typeahead search whose results render in a virtual
scroller with batch-based pagination — and the owner's "focus on
performance" (2026-12-03). For the user: type a phrase, see NASA images as
you type, scroll through tens of thousands of them smoothly, open one.
First feature of tier 1; `search/query-history` and
`annotations/polygon-editor` build on its actions and components.

Order matters: Foundation → Core HTTP → Data → State → UI → e2e. Every
code task carries its `.spec.ts`; the test is written first and names the
FR in its `it(...)`.

## Foundation

- [x] T001 Bootstrap both apps on Node 24 (`nvm use`, `bash scripts/bootstrap.sh --name nasa-image-search`), first commit `chore: bootstrap from starter kit`, `pnpm verify` green on the bare scaffold — plan «File structure» (preceding step) · `apps/web/`, `apps/api/`, `package.json` — 4a321af (Angular 22.3.2, Nest 12.6.3; verify: web 2/2, api 1/1 + e2e 1/1, initial 219 kB)
- [x] T002 — 0219c28 · Dependencies and tooling: `primeng`, `@primeuix/themes`, `primeicons`, `@angular/cdk`, `@ngrx/{store,effects,entity,store-devtools}`, `zod`; dev `tailwindcss`, `@tailwindcss/postcss`, `tailwindcss-primeui`, `prettier-plugin-tailwindcss`, `@ngrx/eslint-plugin`, `@playwright/test`; `apps/web/.postcssrc.json`; Tailwind plugin in `.prettierrc` (ADR-0004); `@ngrx/eslint-plugin` in `apps/web/eslint.config.mjs`; budgets in `angular.json` — plan «File structure» · `apps/web/package.json`, `apps/web/eslint.config.mjs`, `apps/web/angular.json`, `apps/web/.postcssrc.json`, `.prettierrc`
- [x] T003 — ab15ba1 (web 2/2; initial 480 kB raw / 112 kB transfer; budgets raised to 600/700 kB, see HANDOFF → Deviations; `app.routes.ts` `'' → search` lands with T045) · App shell and config: `app.config.ts` (`withFetch()`, `provideStore` with `runtimeChecks`, `provideEffects`, `provideStoreDevtools`), `app.routes.ts` (`''` → `search`), `app.component` header, `NASA_API_BASE_URL`, `SEARCH_CONFIG` + `DEFAULT_SEARCH_CONFIG`, `environment.ts`, `index.html` preconnects, `providePrimeNG` (Aura, `darkModeSelector: 'system'`, `ripple: false`), `styles.css` (`@import "tailwindcss"`, `@plugin "tailwindcss-primeui"`, `@theme` tokens, reduced motion) — FR-025, FR-026 · plan «Styling», «Configuration» · `apps/web/src/app/app.config.ts`, `app.routes.ts`, `core/config/*`, `src/environments/*`, `src/index.html`, `src/styles/*`

## Core HTTP

- [x] T010 — 4e65e42 (web 12/12) · `AppError` + `error.interceptor.ts` + tests: every row of the plan's error table — FR-018 · `apps/web/src/app/core/error/app-error.ts`, `core/http/error.interceptor.ts`, `.spec.ts`
- [x] T011 — 28792de (web 7/7) · `lru-cache.ts` + tests: grouped LRU with TTL, 51st group evicts the least recently used — FR-014 · `apps/web/src/app/core/http/lru-cache.ts`, `.spec.ts`
- [x] T012 — 65e8010 (web 18/18 incl. lru) · `http-context.tokens.ts` + `cache.interceptor.ts` + tests: GET with `CACHE_POLICY` only, hit within TTL, miss after, in-flight sharing — FR-014, FR-015 · `apps/web/src/app/core/http/http-context.tokens.ts`, `core/http/cache.interceptor.ts`, `.spec.ts`
- [x] T013 — cd91f18 (web 7/7) · `retry.interceptor.ts` + tests (fake timers): 0/429/5xx retried at 500 ms then 1 500 ms, 4xx not, gives up after 2 — FR-017 · `apps/web/src/app/core/http/retry.interceptor.ts`, `.spec.ts`

## Data

- [x] T020 — 3f6605d (web 7/7) · `normalisePhrase` + tests: trim, collapse, lower-case, slice at 100 — FR-002, FR-004 · `apps/web/src/app/features/search/data/phrase.ts`, `.spec.ts`
- [x] T021 — 08ace2d (web 14/14) · `search.models.ts`, `nasa-images.schemas.ts` (Zod, `looseObject`), `nasa-images.mapper.ts` + tests: variant preference, missing dims → `null`, `encodeURI`, host allow-list, missing preview → placeholder — FR-016, FR-022, FR-023 · plan «Data model», «API contract» · `apps/web/src/app/features/search/data/*`
- [x] T022 — 5e71135 (web 4/4; cap answer verified: HTTP 400 `{ reason }`) · `NasaImagesApi.search(phrase, page)` + tests (`HttpTestingController`): query string, `CACHE_POLICY`/`RETRY_POLICY` contexts, schema failure → `response.invalid`; verify and record the real status of the API's cap answer in the plan's error table — FR-008 · `apps/web/src/app/features/search/data/nasa-images.api.ts`, `.spec.ts`, `plan.md` «API contract»

## State

- [x] T030 — 1811cc3 (web 20/20; `createSearchReducer(config)` + `createFeatureSelector` instead of `createFeature`, which cannot type a union) · `search.actions.ts` + `search.reducer.ts` + tests: every transition of the union, stale `batchLoaded` ignored, `end` / `capped`, duplicate ids, `scrollIndexSaved` — FR-004, FR-005, FR-006, FR-008, FR-009, FR-010, FR-011, FR-021 · `apps/web/src/app/features/search/state/search.actions.ts`, `search.reducer.ts`, `.spec.ts`
- [x] T031 — 5daaed2 (web 8/8) · `search.selectors.ts` + tests: results order, counts, `selectLoadRequest`, `selectScrollIndex` — FR-010, FR-021 · `apps/web/src/app/features/search/state/search.selectors.ts`, `.spec.ts`
- [x] T032 — 21b8119 (web 18/18; `@ngrx/operators` added for `concatLatestFrom`) · `search.effects.ts` + marble tests: typeahead (one request for a 10-char burst, `immediate` bypasses the pause, previous request abandoned), load (`switchMap` on phrase, `exhaustMap` on `loadMore`, no request while tail is loading), report (`searchSucceeded` only on page 1 with `total > 0`), announce — FR-001, FR-003, FR-005, FR-007, FR-009, FR-027 · `apps/web/src/app/features/search/state/search.effects.ts`, `.spec.ts`

## UI

- [x] T040 — 056d84d (web 5/5) · Shared `AsyncStateComponent` + tests: hint / loading / empty / error with retry — FR-018, FR-019, FR-020 · `apps/web/src/app/shared/ui/async-state/`, `shared/index.ts`
- [x] T041 — c460b00 (web 7/7) · `SearchBoxComponent` + tests: emits on input, `maxlength`, autofocus, Arrow Down output — FR-001, FR-004, FR-024 · `apps/web/src/app/features/search/components/search-box/`
- [x] T042 — 073daf3 (web 8/8) · `ResultRowComponent` + tests: fixed height, `ngSrc fill` lazy thumbnail in a fixed box, placeholder on error, title / date / centre — FR-012, FR-016, FR-022 · `apps/web/src/app/features/search/components/result-row/`
- [x] T043 — 611ea2b (web 7/7) · `ListTailComponent` + tests: loading-more / end / capped / tail-error with retry, counts — FR-010, FR-011, FR-019 · `apps/web/src/app/features/search/components/list-tail/`
- [x] T044 — 3c11c5a (web 10/10; tail rendered as a footer under the viewport, not inside it — a footer inside a virtual viewport floats after the rendered window) · `ResultListComponent` + tests: CDK viewport with fixed `itemSize`, `loadMore` at the prefetch threshold, listbox keyboard model with `aria-activedescendant`, Enter / Space activate, Escape output — FR-009, FR-013, FR-023, FR-024 · `apps/web/src/app/features/search/components/result-list/`
- [x] T045 — e4a3155 (web 12/12; initial 582 kB raw / 138 kB transfer, lazy search-page 139 kB; live region = CDK `LiveAnnouncer` from the announce effect) · `SearchPage` + tests (`provideMockStore`), `search.routes.ts` with `provideState` / `provideEffects`, `features/search/index.ts`: every page state, retry dispatches, live region, scroll restore on init, 360 px layout — FR-018, FR-019, FR-020, FR-021, FR-025, FR-027 · plan «Web» · `apps/web/src/app/features/search/pages/search/`, `search.routes.ts`, `index.ts`

## e2e and performance

- [x] T050 — 5a7d9bf (smoke e2e 2/2 on chromium + Pixel 7; `src/test-setup.ts` stubs `Element.scrollTo` for jsdom; `@types/node` added) · Playwright setup: `playwright.config.ts` against `ng serve`, `test:e2e` script in `apps/web/package.json`, NASA mock fixtures (`page.route`) with a 20 000-hit phrase, an empty phrase and a failing phrase — plan «Verification» · `apps/web/playwright.config.ts`, `apps/web/e2e/fixtures/*`
- [x] T051 — 1fbdcb0 (e2e 26/26 on chromium + Pixel 7, 12 s; FR-011 cap stays unit-tested — reaching it needs 200 mocked pages) · `e2e/search.e2e-spec.ts`: SC-002 (one request per burst), SC-003 (cached phrase → zero requests), SC-005 (row 1 000 → 20 requests, no duplicates), FR-018 states (offline, empty, 500 ×3 → error → retry), FR-011 cap message, SC-008 keyboard-only flow, axe scan — SC-002, SC-003, SC-005, SC-007, SC-008, FR-011, FR-018 · `apps/web/e2e/search.e2e-spec.ts`
- [x] T052 — 2415b28 + f53cc87 (zod/mini: data chunk 444 → 34 kB raw; trimmed Aura: initial 582 → 489 kB raw / 131 kB transfer; Lighthouse mobile 97/100/100, FCP 1.6 s, LCP 2.5 s, TBT 30 ms, CLS 0; first results 832–839 ms; 2 000 rows p50 16.7 / p95 17.4 / max 18.6 ms, 10 row nodes; `pnpm --filter web perf` 2/2) · Performance evidence: Lighthouse mobile on `/search` with results, frame timing while scrolling 2 000 rows, bundle size vs budget (raw and transfer); measure a trimmed Aura preset (`definePreset` with only the components in use — the full preset is 114 kB raw) and keep it if it saves ≥ 50 kB raw without visual regressions — written to the README performance section — SC-001, SC-004, SC-007 · `README.md`, `apps/web/src/app/app.config.ts`

## Docs

- [x] T060 — f53cc87 · README: replace the starter's "Start" section with how to run the app, the stack, links to ADR-0002 / ADR-0003 / ADR-0004 and a performance section — `README.md`
- [x] T061 — f53cc87 (plan § As built; spec and plan → Implemented) · Spec and plan match the code (real file names, the cap-answer status row, any renamed action) — `docs/specs/search/typeahead-results/{spec,plan}.md`
- [x] T062 — f53cc87 · `HANDOFF.md`: decisions, deviations, known issues, environment traps met during implementation

## Verification

- [x] T070 Targeted tests of the touched files — run per task with `pnpm --filter web exec ng test --include '**/<file>.spec.ts'` (counts on each task above; 159/159 together)
- [x] T071 `pnpm verify` once at the end — green on 2026-12-03 after f53cc87: format ✓, lint ✓, typecheck ✓, web unit 159/159, web e2e 26/26 (chromium + Pixel 7), api unit 1/1, api e2e 1/1, build initial 489 kB raw / 131 kB transfer (budget warn 600 kB)
- [x] T072 `/review` — f24f7b7 · typescript-reviewer, silent-failure-hunter, security-reviewer on `main...HEAD`: 0 CRITICAL; HIGH (cache × retry duplicate) disproved by `interceptors.integration.spec.ts`; MEDIUM dropped-items logging → `AppLogger` in the API; MEDIUM `'error' in action` → `action.type`; LOW announce `.catch`, `isAppError` without cast, template-rule wording, `SEARCH_CONFIG` note in plan; `createFeature` deviation answered (documented in plan + CLAUDE.md); FR-026 test added — unit 164/164, e2e 28/28 after fixes
- [x] T073 `/qa docs/specs/search/typeahead-results/spec.md` — `.qa/reports/2026-12-03-1743-search-typeahead-results.md` (8 BUG: 1 high, 4 medium, 3 low — all fixed, tests first, in 94a82fd) and re-test `.qa/reports/2026-12-03-1815-search-typeahead-results-retest.md` (all 8 closed; 1 new medium — a too-short phrase did not abort the in-flight request — fixed in 1c1bfcb with `takeUntil(inputTooShort)`, announcements gated on the current phrase, total never below the loaded rows; SPEC-GAPs recorded in HANDOFF)

## 2026-12-03 — UI kit change after implementation (ADR-0005)

Owner, on seeing the "Invalid PrimeUI License" banner: "B, we move to
Angular Material, but make it look good, close to the Aura theme, I liked
it". PrimeNG 22 is not MIT (ADR-0005); the four PrimeNG-based
pieces and the theme are redone with Angular Material, themed after Aura.
Spec unchanged (no FR changes); plan § As built updated.

- [x] T080 — 94a82fd · Theme: `src/styles.scss` with `mat.theme()` on the generated Aura-seed palettes (`src/styles/_theme-colors.scss`), `theme-type: color-scheme`, Inter/system typography, density 0, `mat.button-overrides` / `mat.form-field-overrides` for 6 px radii; `src/styles.css` `@theme inline` mapping Tailwind colour names onto `--mat-sys-*`; remove `tailwindcss-primeui`, `primeicons` — FR-025, FR-026 · `apps/web/src/styles.{scss,css}`, `angular.json` styles
- [x] T081 — 94a82fd (unit 171/171, e2e 28/28) · Components on Material: `AsyncStateComponent` (`matButton="outlined"`, `mat-spinner`), `SearchBoxComponent` (`mat-form-field` outline + `matInput`, inline SVG search icon), `ListTailComponent` (`mat-spinner`), `ResultRowComponent` (inline SVG placeholder), `AppComponent` / templates: semantic utilities (`bg-surface`, `text-on-surface`, `text-on-surface-variant`, `border-outline-variant`, `bg-secondary-container`) — FR-016, FR-018, FR-019, FR-022, FR-024 · the four component folders, `app.component.html`
- [x] T082 — 94a82fd · Remove PrimeNG: `providePrimeNG`, `core/theme/aura.preset.ts`, packages `primeng`, `@primeuix/themes`, `primeicons`, `tailwindcss-primeui`; `pnpm verify` green — plan § As built · `app.config.ts`, `package.json`
- [x] T084 — 59b87b4 (violator from `core` caught, own-domain deep import allowed) · Domain boundaries as lint: `import-x/no-restricted-paths` zones (`core` ↛ `features`/`shared`, `shared` ↛ `features`, `features/<a>` → `features/<b>` only via `index.ts`), one zone per domain documented in `apps/web/CLAUDE.md` — root CLAUDE.md → Architecture rule 2 · `apps/web/eslint.config.mjs`, `apps/web/CLAUDE.md`
- [x] T083 — fb8315b initial 373 kB raw / 100 kB transfer, lazy search-page 199 kB / 37 kB, data 44 kB / 14 kB; Lighthouse mobile 100/100/100, FCP/LCP 0.6 s, TBT 60 ms, CLS 0; perf 2/2: p95 17.3 ms, max 17.8 ms, 10 nodes, first results 842 ms · Re-measure and document: bundle sizes, Lighthouse, perf run; README stack + performance tables; plan § As built; `HANDOFF.md`; ADR-0005 → `Accepted` on merge — SC-001, SC-004, SC-007 · `README.md`, `docs/specs/search/typeahead-results/plan.md`

## 2026-12-03 — FR-004 minimum counts letters and digits only

Owner, on the QA re-test SPEC-GAP (`a!` searched — punctuation counted
toward the two-character minimum): "Only letters and digits". Changed in the
spec: FR-004 and an Edge Case. Branch: `fix/polygon-editor-spec-gaps`.

- [x] T090 — 3efc1f2 (web unit 495/495; e2e annotations + search 62/62; lint, typecheck green) · `isTooShort` counts `\p{L}\p{N}` only; the typeahead effect and the history load use it; `normalisePhrase` unchanged; e2e "a!" shows the minimum hint and sends no request, seen failing before the fix — FR-004, FR-022 · `apps/web/src/app/features/search/data/phrase.ts`, `history-storage.ts`, `state/search.effects.ts`, their `.spec.ts`, `apps/web/e2e/search.e2e-spec.ts`

## 2026-12-04 — FR-009 prefetch distance

Owner, on the performance audit (item 3) and then on the spec: "Yes, 40
rows". Changed in the spec: FR-009 (10 → 40 rows). SC-005 unchanged, since
40 stays below the batch of 50. Branch: `perf/search-quick-wins`.

- [x] T091 — c0e3678 · `prefetchRows` 40; frames stuck at the end of the list in a 10 s fling at 5 000 px/s 353/602 → 10/602 (production build, Pixel 7, 4× CPU, slow 4G); config spec, result-list spec and the search e2e updated; SC-005 e2e passes unchanged

## 2026-12-06 — FR-028 page not found

QA of `platform/prerender` found `/nope` ending at `/` with an empty page,
`NG04002` in the console and the app never ready — older than prerender:
the routes had no catch-all. Owner: "A «Page not found» page" — a simple
page with an explanation and a link to search; the address stays as typed.
Added to the spec: FR-028, User Story 3 scenario 6 and an Edge Case. Branch:
`fix/page-not-found`.

- [x] T092 — 596035a (routes spec red first: 5 × `NG04002`; then routes + page 14/14, e2e `not-found` 8/8 on Desktop Chrome and Pixel 7, prebuilt e2e 105/105) · Tests first: the routes draw the not-found page for `/nope` and `/search/extra` without changing the address; the page has its heading, sentence, link and title; e2e on `ng serve` (Desktop Chrome and Pixel 7): the page, the address kept, the app ready, no console error, the link followed with the keyboard, no horizontal scroll at 360 px; the production build answers `/nope` the same way — FR-028 · `apps/web/src/app/app.routes.spec.ts`, `features/search/pages/not-found/not-found.page.spec.ts`, `apps/web/e2e/not-found.e2e-spec.ts`, `apps/web/e2e/prebuilt/not-found.prebuilt-spec.ts`
- [x] T093 — 596035a (`pnpm verify` green: web unit 1286/1286, web e2e 248/248, prebuilt e2e 105/105, build prebuilds 3 routes, `check-prebuilt-pages` ok) · `NotFoundPage` in the search domain, a `**` route last under the app's lazy parent (inside the sync providers, so the header's sign-out works there too), titles on the search routes so the title is right again after the link; the `**` server route stays client-rendered, so the build's page check is unchanged — FR-028 · `features/search/pages/not-found/`, `features/search/search.routes.ts`, `features/search/index.ts`, `apps/web/src/app/app.routes.ts`

## 2026-12-06 — FR-018 hint without "Results appear as you type"

Owner, 2026-12-06: "'Results appear as you type — no button, no Enter.' — I
would remove that" (`handoff/decisions.md`). The initial hint is the title
"Search the NASA image library" alone; searching from typing alone (FR-001)
is unchanged. Changed in the spec: FR-018 and User Story 1 scenario 8. The
work is done on the `annotations/annotated-images` branch, as its task group
«Hint sentence».

- [x] T094 The idle hint has no sentence; the page spec asserts the title and the absence of the sentence — FR-018 · done as [`annotations/annotated-images`](../../annotations/annotated-images/tasks.md) T900–T901 — 94378f8, fff9cd3 (page spec 37/37)
- [x] T095 The prebuilt first page carries the title only, and the build check refuses the sentence — FR-018 (prerender FR-001) · done as `annotations/annotated-images` T900–T902 — fff9cd3, 0f8d8e1 (node:test 40/40, prebuilt 18/18)

## Open

- Resolved · Git — lifted by the owner on 2026-12-03 ("we drop git"); `git init -b main` done, first commit comes with T001.
- Resolved · Package name — `nasa-image-search` (owner: "OK", 2026-12-03).
- Resolved · Local toolchain: Node 24.18 and pnpm 12.26 in place since T001.
- Resolved · UI kit — PrimeNG + Tailwind, Aura preset (owner: "yes, do the ADR and the plan edits, the Aura preset", 2026-12-03); ADR-0004 written, the three plans and `apps/web/CLAUDE.md` updated.
