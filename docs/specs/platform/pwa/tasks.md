---
spec: ./spec.md
plan: ./plan.md
status: In progress
owner: '@reddnick'
created: 2026-12-05
updated: 2026-12-06
branch: feat/platform-pwa
---

# Tasks: PWA

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T610 Offline Store budget + tests — FR-026 · apps/web/src/app/core/offline/offline-store.ts — a1b2c3d (web 12/12)`

This is an extra after tier 2. The owner, 2026-12-03, on extras: "service
workers capacitor etc". The spec was approved 2026-12-04 with installation
removed. On 2026-12-05 the owner said "PWA plan now", so this plan is
written before sync is merged. For the user: a repeat visit starts at
once, and the app opens and stays useful offline — history, saved
results, saved images and the editor — with a safe update path. Nothing
changes while online.

Order: core → search → annotations → account and sync seams → platform
→ API → PWA e2e → docs → verification. Each test task comes with or
before the code it covers. The owner answered the plan's four questions
on 2026-12-05 (plan «Decisions»); the ADRs that record them (T600–T602)
were written the same day (owner: "ADR for PWA (T600–T602)").

## Decisions

- [x] T600 ADR: Angular service worker over our own worker and Workbox — plan «Decisions» Q1 · `docs/adr/0010-angular-service-worker-over-own-worker-and-workbox.md` — 1599c15 (Proposed)
- [x] T601 ADR: saved content in IndexedDB through our own wrapper — plan «Decisions» Q4 · `docs/adr/0011-saved-content-in-indexeddb-through-own-wrapper.md` — 0689450 (Proposed)
- [x] T602 ADR: same-origin image proxy for saving NASA assets — plan «Decisions» Q2 · `docs/adr/0012-same-origin-image-proxy-for-saving-nasa-assets.md` — 6c514e7 (Proposed)

## Core

- [x] T605 Dependencies: `@angular/service-worker@22.3.2`, `fake-indexeddb` (dev) — plan «Service worker», «Core» · `apps/web/package.json`, `src/test-setup.ts` — dc5e3ef (`fake-indexeddb` 6.2.9; core 142/142 unchanged)
- [x] T606 `OFFLINE_CONFIG`, `APP_VERSION` tokens + tests — FR-018, FR-026, FR-008 · `core/config/{offline-config,app-version}.token.ts` — 3d0e148 (offline-config + app-version 5/5)
- [x] T607 `NETWORK_ONLINE_NOW` + tests — plan «Core › Connection» · `core/lifecycle/online.token.ts` — 9d9e4fa (online.token 5/5)
- [x] T608 Retry interceptor: no retry offline, tests first — FR-012, FR-009 · `core/http/retry.interceptor.ts` — 2e2d966 (retry.interceptor 9/9, core/http 63/63)
- [x] T609 `BrowserStorage.freeze()`, tests first — FR-016 · `core/storage/browser-storage.ts` — eec5194 (browser-storage 19/19, sync data 144/144; `trySet` changes nothing when frozen — `handoff/deviations.md`)
- [x] T610 `OfflineDb` (open, upgrade, `versionchange`, unavailable) + tests — FR-017, FR-027 · `core/offline/offline-db.ts` — 6a17034 (offline-db 10/10)
- [x] T611 `OfflineStore` budget, eviction order, orphan thumbnails, `keepResults`, `setPolygons`, `clear` — tests first — FR-008, FR-011, FR-025–FR-028 · `core/offline/offline-store.ts` — 2e0d32f (offline-store 19/19; `removed` stream added — `handoff/deviations.md`)
- [x] T612 `OfflineImages`: asset URL → proxy path, download, object URLs, revocation + tests — FR-011, FR-027 · `core/offline/offline-images.ts` — 8aba361 (offline-images 17/17; `save(…, hasPolygons)` — `handoff/deviations.md`; web core 202/202, web lint and typecheck green)
- [x] T613 ESLint: `features/platform` zone; FR-029 `persist()` ban with a failing fixture — FR-029 · `apps/web/eslint.config.mjs` — 0752f8b (`scripts/eslint-rules.spec.mts` 6/6, web scripts 18/18; web lint and typecheck green; selector narrowed to `storage.persist()` — `handoff/deviations.md`)

## Search

- [x] T620 `SavedResults` + Zod schema + tests (round trip, unreadable, 7 days) — FR-007, FR-008 · `features/search/data/saved-results{,.schemas}.ts` — 1c829be (saved-results 7/7)
- [x] T621 `NasaImagesApi.search` returns `fetchedAt` (`Date` header) + api spec — FR-007 · `features/search/data/nasa-images.api.ts` — 7f31bff (nasa-images.api 7/7, search 278/278)
- [x] T622 Reducer and selectors: `offline` state, `savedAt`, `savedThumbnails`, `needs-connection` tail — tests first — FR-009 · `features/search/state/search.{actions,reducer,selectors}.ts` — 12ab58e (search reducer + selectors 88/88 within search 288/288)
- [x] T623 Effects: offline branch of `loadFirstPage`, `saveFirstBatch`, `pruneSavedResults`, `connectionReturned` — marble tests first — FR-007–FR-010 · `features/search/state/search.effects.ts` — 37f0647 (search.effects 31/31, search 295/295)
- [x] T624 History remembers `savedBatchLoaded`, never `savedBatchMissing` + tests — FR-005, FR-009 · `features/search/state/history.effects.ts` — 6856044 (history.effects 24/24)
- [x] T625 Thumbnails: `result-row` three branches + `shown`; `saveThumbnail`, `resolveSavedThumbnails` — tests first; a row never shown is never downloaded — FR-011, FR-012 · `features/search/components/result-row/`, `search.effects.ts` — 66012ff (result-row 12/12, result-list, search.effects 34/34, page; search 308/308)
- [x] T626 Page and tail UI: offline state, "Saved …" line, "More results need a connection" + page spec — FR-009 · `features/search/pages/search/`, `components/list-tail/` — 64226d1 (list-tail, saved-ago 6/6, search page; search 318/318)

## Annotations

- [x] T630 Viewer image source union in state + selectors + tests — FR-006, FR-012 · `features/annotations/state/annotations.{actions,reducer,selectors}.ts` — 1bfd62c (annotations reducer + selectors; annotations 237/237)
- [x] T631 Effects `resolveViewerImage`, `saveViewerImage`, `markPolygons` — marble tests first — FR-006, FR-011, FR-028 · `features/annotations/state/annotations.effects.ts` — 98ccefb (annotations.effects +7; annotations 244/244)
- [x] T632 Dialog renders `network` / `saved` / `unavailable`; offline "Try again" makes no request — component spec — FR-006, FR-012, User Story 2 scenario 5 · `features/annotations/components/polygon-editor-dialog/` — ad02308 (polygon-editor-dialog 27/27; annotations 248/248)

## Account and sync seams

- [x] T640 `PendingSignOut` + tests — FR-024 · `features/account/data/pending-sign-out.ts` — a4f3a18 (pending-sign-out 5/5)
- [x] T641 Offline sign-out, `settlePendingSignOut`, session check, sign-in and sign-up wait for it — marble tests first — FR-024 · `features/account/state/account.effects.ts` — 1c77afc (account.effects +7, account.api +1; account 284/284; shared commit with T642)
- [x] T642 Offline sign-in and sign-up say they need a connection, no request — tests first — FR-022 · `account.effects.ts`, `data/account-messages.ts` — 1c77afc (account.effects +2; shared commit with T641)
- [x] T643 `selectIsSubmitting` (account), `selectInboxWaiting` and `selectIsIndicatorShown` (sync) exported + selector tests — FR-015, FR-019 · `features/account/index.ts`, `features/sync/index.ts` — c0ae950 (account selectors +1, sync selectors +2; account + sync 603/603)

## Platform

- [x] T650 Domain scaffold: actions, reducer (`UpdateState`), selectors incl. `selectUpdateBlocked` — tests first — FR-014, FR-015, FR-019 · `features/platform/state/` — 218934f (platform reducer 8/8, selectors 5/5)
- [x] T651 `AppUpdates` over `SwUpdate` + tests with a fake `SwUpdate` — FR-013, FR-014 · `features/platform/data/app-updates.ts` — c79e591 (app-updates 5/5)
- [x] T652 `TabChannel` (`BroadcastChannel` + storage fallback) and `PlatformStorage` + tests — FR-014, FR-016 · `features/platform/data/` — ee45a40 (tab-channel 6/6, platform-storage 2/2)
- [x] T653 Effects: `checkForUpdates`, `versionReady`, `dismiss`, `switchWhenIdle`, `announceBuild`, `freezeOnNewerBuild` — marble tests first — FR-013–FR-016 · `features/platform/state/platform.effects.ts` — f3acf01 (platform.effects 10/10)
- [x] T654 Effect `clearSavedContent` on sign-out and account removal + tests — FR-025 · `platform.effects.ts` — 1cf0e98 (platform.effects clearSavedContent 1/1)
- [x] T655 `SwRegistrationGate` + `openRegistrationGate` + tests — FR-003 · `core/pwa/sw-registration-gate.ts`, `platform.effects.ts` — acefe00 (sw-registration-gate 1/1, platform.effects openRegistrationGate 2/2 + gate-first check 1/1)
- [x] T656 Components `offline-indicator`, `update-notice`, `app-version` + specs (roles, 360 px) — FR-014, FR-018, FR-019 · `features/platform/components/` — 98e66d3 (offline-indicator 2/2, update-notice 4/4, app-version 2/2; 360 px in the PWA e2e)
- [x] T657 Wiring: `PLATFORM_PROVIDERS` in the lazy parent; shell `@defer` blocks and footer — plan «Web» · `app.routes.ts`, `app.component.{ts,html}`, `features/platform/index.ts` — 15b1cb9 (app.routes + app shell 63/63 with platform; pnpm build green, main 422.2 kB raw)
- [x] T658 Service worker: `ngsw-config.json`, `angular.json` production `serviceWorker`, `provideServiceWorker` + `SwRegistrationOptions` factory, no manifest — FR-001, FR-002, FR-004, FR-020, FR-023, FR-030 · `apps/web/ngsw-config.json`, `angular.json`, `app.config.ts` — cb61038 (sw-registration 2/2; pnpm build green: ngsw.json index /index.csr.html, 39 files incl. 4 HTML, every hash matches; prebuilt e2e 105/105 with workers blocked)
- [x] T659 `scripts/build.mts` defines `APP_BUILD`; `build` script uses it — FR-018 · `apps/web/scripts/build.mts`, `apps/web/package.json` — a422138 (app-build 3/3; pnpm build green — the bundle carries the short sha and time); footer placeholder 5417158 (prebuilt e2e 103/103)

## API — image proxy for saving (plan «API contract»)

- [x] T670 Env `IMAGE_ASSETS_TIMEOUT_MS`, `IMAGE_ASSETS_MAX_BYTES`, `IMAGE_ASSETS_PER_MINUTE` + `AppConfig` getters + env schema tests — plan «Configuration» · `apps/api/src/config/{env.schema,app.config}.ts` — a98ef94 (env schema 12/12)
- [x] T671 `imageAssetParamsSchema` + tests (pattern, `/`, `\`, `..`, control characters, lengths) — plan «API contract» · `apps/api/src/modules/image-assets/image-assets.schemas.ts` — 14173f1 (schemas 36/36)
- [x] T672 `ImageAssetsErrorCode`, `NASA_ASSET_ORIGINS` allow-list — plan «API contract» · `image-assets.{errors,constants}.ts` — 3e82640
- [x] T673 `NasaAssetSource` (upstream fetch: no redirect, no cookies, timeout, size cut-off with and without `Content-Length`) + tests against a local HTTP server — FR-011 · `nasa-asset-source.ts` — 18b9d91 (nasa-asset-source 14/14)
- [x] T674 Service: build and re-check the URL against the allow-list, type check, error mapping — unit tests first with a fake source — FR-011 · `image-assets.service.ts` — 4285886 (service 26/26)
- [x] T675 `ImageAssetLimiter` (per-IP per minute, `Retry-After`) + tests — plan «API contract › Throttling» · `image-asset-limiter.ts` — d5ae572 (limiter 5/5)
- [x] T676 `ResponseInterceptor` passes `StreamableFile` unwrapped — test first — plan «API contract › Response envelope» · `apps/api/src/common/interceptors/response.interceptor.ts` — b95f91b (response.interceptor 3/3)
- [x] T677 Controller, module, Swagger, `AppModule` registration — plan «API contract» · `image-assets.{controller,module,openapi}.ts`, `index.ts`, `src/app.module.ts` — faae987 (service 27/27, docs e2e 14/14; the 200-only `Cache-Control` fixed in T678)
- [x] T678 e2e: 200 + headers, 422 `details`, 404, 413, 429 + `Retry-After`, 502 (redirect, 5xx, non-image), 504, envelope, Swagger lists the route — FR-011 · `apps/api/test/image-assets.e2e-spec.ts` — 84926fa (image-assets e2e 20/20; api unit 299/299, api e2e 136/136)

## PWA e2e

- [x] T680 Spike: two production builds, `serve-builds.mjs`, `playwright.pwa.config.ts`; confirm `context.route` sees worker requests (else the server mocks `/api`) — plan «Verification» · `apps/web/e2e/pwa/`, `apps/web/playwright.pwa.config.ts`, `package.json` `test:e2e:pwa` — 8347157 (spike: Chromium routes and offline reach the worker; Firefox's do not — offline start only)
- [x] T681 Repeat visit and every screen offline — SC-001, FR-001, FR-002, FR-004 · `e2e/pwa/app-on-device.pwa-spec.ts` — 7e415dd (pwa e2e: chromium 4/4, firefox offline start 1/1; SC-003 unthrottled 113–116 ms Chromium, 162–182 ms Firefox, 20/20 each)
- [x] T682 Offline: history, saved results, missing phrase, tail, saved image + polygons, an unseen row's placeholder, reconnect — User Story 2, FR-005–FR-012, FR-019, SC-003–SC-005 · `e2e/pwa/offline.pwa-spec.ts` — d67c1d0 (pwa e2e offline journey 1/1, Chromium; SC-004 33 ms results, 96 ms image)
- [x] T683 Updates with build B: notice, Reload in two tabs, busy gesture, dismissal, next start, a new tab next to an old one, the worker's own check offline — User Story 3, FR-013–FR-016, SC-006 · `e2e/pwa/updates.pwa-spec.ts` — 9ef6a8a + 995ed8a (pwa e2e updates 5/5, Chromium)
- [x] T684 Signed in offline, offline sign-out and pending settlement, SC-010 store scan, storage limit (1 MB), no request after close — User Stories 5 and 6, FR-022–FR-028, FR-030, SC-007, SC-009, SC-010 · `e2e/pwa/accounts-and-limits.pwa-spec.ts` — b55b9a2 (pwa e2e accounts and limits 5/5, Chromium; limit test with 9 MB images against the real 50 MB — deviation)
- [x] T685 Run the PWA suite (Chromium, Firefox; WebKit if it runs workers) — counts here — 31fe149 (test:e2e:pwa: 17 passed — Chromium 15/15, Firefox and WebKit offline start 1/1 each — 28 skipped by design; SC-003 unthrottled 20/20 per browser: Chromium 93–120 ms, Firefox 166–191 ms, WebKit 140–172 ms)

## Docs

- [x] T690 Plan matches the code (names, routes); `perf/lcp-waterfall` and prerender re-checked — plan «Edge cases» — 24cc57b (plan: file structure, Service worker, Registration, Verification, Interplay re-checked against perf and prerender on main; plan → Implemented)
- [x] T691 Spec matches the code; FR numbers unchanged (the FR-011, FR-013, FR-014 and Out of Scope changes of 2026-12-05 are already in) — spec — 24cc57b (spec unchanged, FR numbers unchanged; prerender FR-019, US5-1, SC-009 changed 2026-12-06 in 5e314dc)
- [x] T692 `HANDOFF.md`: deviations and known issues found while building — 24cc57b (HANDOFF Known issues: sign-out after an offline start, idle tab with suggestions open, SC-002 score, T698; four Environment traps)
- [x] T693 `docs/specs/README.md` row and statuses — 24cc57b (README row: plan Implemented, tasks In progress; prerender tasks Done)

## Verification

- [x] T695 Targeted tests of the touched files — `offline|saved|platform|search|annotations|account` (N/N) — 1465/1465 in 127 files (core, search, annotations, account, sync, platform, app shell), with each task
- [x] T696 `pnpm verify` once at the end — web N/N, api unit N/N, api e2e N/N, web e2e N/N — 3f06748 — one run, 116 s: format, lint, typecheck; contracts 50/50, api 317/317, web 1491/1491, scripts 72/72; api e2e 140/140, web e2e 248/248, live 2/2; build (initial 457.9 kB raw); prebuilt e2e 105/105. Then test:e2e:pwa on fresh builds: 18 passed, 30 skipped by design (Chromium 16, Firefox and WebKit offline start 1 each)
- [x] T697 Measurements: SC-001, SC-002 (vs `main`), SC-003 — `pnpm --filter web perf`, numbers in README — 164b608 + 24cc57b (throttled mobile: SC-001 repeat visit median 336 ms ≤ 1 s; SC-003 offline start median 325 ms ≤ 2 s; SC-002 usable 2797 vs 2679 ms on main b3b7427, +4.4 % ≤ 5 % after the platform preload fix (was 3333 ms, +24 %); SC-002 score: Lighthouse 13.7.0 mobile, run by the owner 2026-12-06 on the production build at 0e4d639 — performance 100, accessibility 100, LCP 0.8 s, CLS 0, TBT 60 ms; numbers in README)
- [ ] T698 Manual matrix FR-020: Chrome, Edge, Firefox, Safari — desktop and mobile — offline start and update notice
- [x] T699 `/review` — findings fixed or answered — typescript, silent-failure and security reviews, no CRITICAL; owner 2026-12-06: fix all. HIGH 1–2 27932da + 69be81d (platform 63/63), HIGH 3 080502e, HIGH 4 82976ea, MEDIUM 5 760a76e (account 293/293), MEDIUM 6 10f7e95, MEDIUM 7 f5c8c6a (search 329/329), MEDIUM 8 709f646, MEDIUM 9 2012ea3. The two open points answered: offline sign-out after an offline start db5c433 + 981a5fa (e2e), suggestions busy only after use 4fb0235. `pnpm verify` green after them (web 1523/1523, scripts 73/73, web e2e 248/248, prebuilt 105/105, api 317/317 + 140/140); `test:e2e:pwa` 19 passed
- [x] T700 `/qa docs/specs/platform/pwa/spec.md` — report path, BUGs fixed and re-tested — run 1: `.qa/reports/2026-12-06-platform-pwa.md` (9 BUG, 1 SPEC-GAP); SPEC-GAP and BUGs 1, 3–7 fixed in `78248cf..96cf335` (8 browser journeys red on 2d869ab, then green); BUG 2 fixed by compare-and-set (owner: "Compare-and-set", `683f72f` red, then green); BUGs 8, 9 and the rest of BUG 3 accepted into the spec (owner); re-test: `.qa/reports/2026-12-06-platform-pwa-retest.md` (0e4d639) — earlier findings fixed or as amended, 2 new BUGs fixed (journeys red in `61fdc89`, then green); re-test 2: `.qa/reports/2026-12-06-platform-pwa-retest-2.md` (839c9d1) — every earlier finding fixed, 1 new BUG (Low, the bar covered the footer's version) fixed (journey red in `a60c8cf`, then green in `53076fe`)

## Open

- ~~The plan is Approved (owner, 2026-12-05: "Approved, implementation after the sync merge"); implementation starts once sync is on main.~~ Done: the plan is Implemented (2026-12-06).
- Owner, 2026-12-05: "PWA: image proxy in the API", "Prerender first, then PWA" — the API image proxy (T670–T678) is built now on `feat/platform-pwa`, in parallel with prerender, as the only part that does not touch the web build; every other task waits for prerender on `main`.
- Owner, 2026-12-06: "PWA: IndexedDB wrapper" — the PWA core (T605–T612) is built now on `feat/platform-pwa`, in parallel with prerender's review fixes, without touching the web build, app config, routes or pages.
- ~~When implementation starts is the owner's call; the account and sync
  seams (T640–T643) build on `feat/sync-user-data`.~~ Built (T640–T643).
- 2026-12-06: prerender reached `main` and everything else was built after it. Owner on T658: "A: index.csr.html for every address" — the worker answers every navigation with `index.csr.html` (prerender FR-019, User Story 5 scenario 1, SC-009 changed 2026-12-06).
- Open: T698 only — the manual matrix (Chrome, Edge, Firefox, Safari; desktop and mobile), which the owner is running now. T699 (`/review`) and T700 (`/qa`, three reports, every finding fixed or accepted into the spec by the owner) are done. The spec stays `Approved` until T698 is in; then it moves to `Implemented`.
