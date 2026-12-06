---
spec: ./spec.md
plan: ./plan.md
status: Done
owner: '@reddnick'
created: 2026-12-05
updated: 2026-12-07
branch: feat/platform-prerender
---

# Tasks: Prerender

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T811 Search box at takeover + tests — FR-010, FR-011 · apps/web/src/app/features/search/components/search-box/ — a1b2c3d (web unit 512/512)`

Perf item 8 of the 2026-12-04 audit (owner: "8: prerender /search"), taken
forward after items 1–6 left LCP at 2.80 s (owner, 2026-12-05: "Yes,
finish the spec and do it"). The plan was written on 2026-12-05 before the
merges (owner: "Prerender plan now"). For the user: the search page and
the privacy policy appear as soon as the page arrives, the app takes over
without a jump, and nothing personal is ever in the delivered page.

Order: T800 (ADR), then the build
(T801–T807), then takeover (T810–T814), then browser checks on the built
output (T820–T829), then measurement (T830–T834). Every code task carries
its test, written first and named after the FR it proves. The owner's
answers to Q1–Q5 (2026-12-05, plan «Decisions») are folded into the tasks
marked _(Qn)_.

## Decisions

- [x] T800 ADR-0013 "Build-time prerender with hydration" — Q1, Q2: prerender in static output mode over an app shell, a snapshot or a run-time server; v22 hydration defaults; the two new dependencies; the costs (server entry, the start-up code rule, `index.csr.html` for hosts and the service worker). Add it to the ADR index and the plan's `related-adrs` · `docs/adr/0013-build-time-prerender-with-hydration.md`, `docs/adr/README.md` — d4e37a8 (ADR-0013 `Proposed`, `Accepted` on merge; indexed; linked from the spec and the plan `related-adrs` in 410ce0a)

## Build

- [x] T801 Add `@angular/ssr@22.3.0` and `@angular/platform-server@22.3.2`, check `provideServerRendering`, `withRoutes`, `RenderMode` and `ServerRoute` against the installed types, and fix the plan if any name differs — plan «Build and server rendering» _(Q1)_ · `apps/web/package.json`, `pnpm-lock.yaml` — 1718b69 (exact versions; `provideServerRendering`, `withRoutes`, `RenderMode`, `ServerRoute` in `@angular/ssr` and `provideClientHydration`, `withNoHttpTransferCache`, `BootstrapContext` in `@angular/platform-browser` as the plan names them — no plan change)
- [x] T802 Pure checks of the delivered HTML + node:test spec on fixture pages, written first (red) · `apps/web/scripts/prebuilt-pages.mts`, `.spec.mts`. The checks:
  - `/` and `/search` are the search page: header, an autofocused field with its label, the hint; no `http-equiv="refresh"` — FR-001, FR-003;
  - `/privacy` has the policy's headings — FR-002;
  - exactly three prebuilt files plus an `index.csr.html` whose `<app-root>` is empty — FR-004;
  - no email, no account or sync wording other than "Checking sign-in", no "Clear history", no transfer-cache entry — FR-005, FR-014;
  - no `@font-face` — FR-007;
  - the scripts message — FR-017.

  Done in 7c12b9a (node:test 33/33; red first: the module did not exist). FR-007 is its own `checkFonts`.

- [x] T803 Server rendering wired: `main.server.ts`, `app.config.server.ts`, `app.routes.server.ts` (Prerender `''`, `'search'`, `'privacy'`; Client `'**'`), `angular.json` (`server`, `outputMode: static`), `provideClientHydration(withNoHttpTransferCache())`; `check-prebuilt-pages.mts` runs T802 on `dist/` in `pnpm build` — FR-001, FR-002, FR-004 _(Q1, Q2)_ · `apps/web/src/main.server.ts`, `apps/web/src/app/app.config{,.server}.ts`, `apps/web/src/app/app.routes.server.ts`, `apps/web/angular.json`, `apps/web/package.json`, `apps/web/scripts/check-prebuilt-pages.mts` — 3b7bd82 (`ng build` prerenders 3 routes and writes `index.csr.html`; the page check then fails, as planned, on what later tasks build: the session check's "Account unavailable" (T804), the `/` redirect page (T805), no autofocus (T811), no scripts message (T812). The privacy headings are read from its template)
- [x] T804 Server guards, each with its unit test first, then T803 is green. Confirm on the first build whether the server window lacks `navigator`; if so, guard `SyncLeader` and `NETWORK_ONLINE` with tests named after the plan row — FR-005, FR-014 · plan «Start-up code on the server» _(Q3)_. The guards:
  - `ACCOUNT_SERVER_PROVIDERS` (`me()` never answers);
  - `noNetworkInterceptor` (throws `prerender.network-refused`);
  - `ServerErrorHandler` (rethrows).

  Files: `apps/web/src/app/features/account/{index.ts,data/account-server.api.ts}`, `apps/web/src/app/core/http/no-network.interceptor.ts`, `apps/web/src/app/core/error/server-error-handler.ts`

  Done in 1ce47d0 (web unit 8/8 in the three new specs, red first). The handler also destroys the app, so a caught refusal still fails the build (plan updated, `handoff/deviations.md`). The server window has `navigator` without `locks` or `BroadcastChannel`: no guard needed. The build's page check now passes the account wording; it still fails on the `/` redirect (T805), autofocus (T811) and the scripts message (T812).

- [x] T805 Routes: `''` and `'search'` both draw the search page under one parent that carries the search state, and the redirect goes. Change the e2e address assertions first — FR-003 _(Q4)_ · `apps/web/src/app/app.routes.ts`, `apps/web/src/app/features/search/search.routes.ts`, `apps/web/e2e/app.e2e-spec.ts`, `apps/web/e2e/account-area.e2e-spec.ts` — 1cc5715 (web unit `app.routes.spec` 6/6, red first on `/` → `/search`; e2e `app` + `account-area` 18/18 on chromium and mobile through `ng serve` with server rendering. `account-area` needed no change: its `/search` is `DEFAULT_RETURN_URL` after a deletion; plan updated)
- [x] T806 Preloads revisited. Inspect the first build's prebuilt pages for Angular's route `modulepreload` links. Keep the dialog guard on every page and `index.csr.html`, and add only the preloads that are missing; spec cases per page. Close the spec's "revisit" assumption in `HANDOFF.md` — FR-012 · plan «Preloads» · `apps/web/scripts/{preload-first-page,first-page-preloads}.mts`, `first-page-preloads.spec.mts` — 3e57f16 (node:test 18/18, the six per-page cases red first. Angular's links never cover the lazy parent, and `/`, `/search` had none with the route's `import()` in a shared function, so the script adds the missing ones to every page; plan «Preloads» updated; assumption closed in `handoff/done.md`)
- [x] T807 `serve-dist.mts` serves each prebuilt file for its address (`/`, `/search`, `/search/`, `/privacy`), falls back to `index.csr.html` for any other path, and sends HTML `no-cache` — plan «Build and server rendering» · `apps/web/e2e/perf/serve-dist.mts` — 58e9ca3 (checked with curl on the build: `/`, `/search`, `/search/` → the search page, `/privacy` → the policy, `/account/sign-in`, `/nope` → `index.csr.html`, all HTML `no-cache`, hashed files immutable; `index.html` is the fallback of a build without prerender)

## Web

- [x] T810 Takeover mark + unit tests: "FR-013: marks `<html data-app-ready>` after the first page is drawn" and "…never after a failed first navigation" — FR-012, FR-013 · `apps/web/src/app/core/lifecycle/takeover.ts` (+ spec), `apps/web/src/app/app.config.ts` — 8faa7f1 (web unit 2/2, red first; the first `NavigationEnd` or `NavigationError` decides, so a failed first navigation never marks)
- [x] T811 Search box at takeover — FR-010, FR-011, FR-015 · `apps/web/src/app/features/search/components/search-box/search-box.component.{ts,html}` (+ spec). Tests first:
  - adopts text typed before takeover with its selection; no `[value]` write on the first render;
  - leaves focus where the user moved it, and focuses the field when nothing has focus;
  - seeds `focused` and opens the suggestions when the field is focused and empty at takeover.

  Then `autofocus` with a line-level lint exception, and the code.

  Done in e2fff18 (web unit: search box 25/25, the six takeover cases red first except the two that hold today; search feature 262/262). The lint exception is a disable/enable pair around the `<input>` (plan updated). The tests stand the renderer's new `<input>` in for the hydrated node.

- [x] T812 Search page — FR-010, FR-013, FR-017, FR-008 _(Q5)_ · `apps/web/src/app/features/search/pages/search/search.page.{ts,html}` (+ spec). Tests first:
  - a phrase typed before takeover is searched once (one `inputChanged`, one search after the pause);
  - the `<noscript>` message and the hidden load-failure message are in the list area, outside the `@switch`;
  - the clear-history slot keeps its size with and without a history.

  Done in bbc6cf5 (web unit: search page 31/31, the three markup cases red first; the typed-before-takeover case already held after T811). `pnpm build` is green from here: `check-prebuilt-pages: 4 pages, 10 policy headings — ok`.

- [x] T813 Privacy page heading focus: only when nothing has focus, `preventScroll`. Test first — FR-008 · `apps/web/src/app/features/account/pages/privacy-policy/privacy-policy.page.ts` (+ spec) — 75cbd00 (web unit 4/4, the two FR-008 cases red first)
- [x] T814 Inline start-up script in `index.html`, proved by T825 and T826 — FR-013, FR-018 · `apps/web/src/index.html`:
  - a 10 s watchdog that shows the load-failure message and hides it again on `data-app-ready`;
  - Reload;
  - one reload on a failed same-origin script or `modulepreload`, keyed by the failed `main` in `sessionStorage`, failing closed.

  Done in 56e1dbc (in all four built HTML files, 937 bytes; written compact under `prettier-ignore` because the build does not minify inline scripts; the browser proof is T825 and T826).

## Browser checks on the built output

- [x] T820 `playwright.prebuilt.config.ts`: built output on :4401 through `serve-dist`; Chromium and Pixel 7, plus Firefox and WebKit for T824; `test:e2e:prebuilt` script, run by the root `verify` after `build` — plan «Verification» · `apps/web/playwright.prebuilt.config.ts`, `apps/web/package.json`, `package.json` — 694a9c3 (Firefox and WebKit run only `no-scripts`; `npx playwright install firefox webkit` was needed on this machine; proved by T821 8/8)
- [x] T821 First page with the app's scripts blocked — FR-001–FR-004, US1 · `apps/web/e2e/prebuilt/first-page.prebuilt-spec.ts`:
  - header, focused field and hint are shown;
  - `/` and `/search` give the same page in one document request with no redirect;
  - `/privacy` shows its full text;
  - `/account/sign-in` loads as before.

  Done in 5933fea (prebuilt e2e 8/8, chromium and mobile; the app's scripts arrive empty so the FR-018 reload stays out of it).

- [x] T822 Takeover with `main` held back, then released — FR-008–FR-011, US2 · `apps/web/e2e/prebuilt/takeover.prebuilt-spec.ts`:
  - title, field and hint boxes are identical before and after;
  - typed "moon" is kept with its caret, one NASA request;
  - focus moved to the header stays;
  - empty field + a history → suggestions over the page;
  - no `NG05xx` console error.

  Done in 7216850 (prebuilt e2e 8/8 on chromium and mobile, 24/24 with `--repeat-each=3`; the NG05xx check runs in every case; the suggestion panel is checked by its overlay pane, since the CDK now places it beside the field as a popover). Plus a client-navigation case added with the fix d1da14c: from `/privacy` the header link leads to a focused field, three times, with no console error (prebuilt suite 128/128 with `--repeat-each=2`).

- [x] T823 Account area, with the account mock signed in and signed out — FR-009, FR-014, FR-015, FR-016, US3 · `apps/web/e2e/prebuilt/account-area.prebuilt-spec.ts`:
  - "Checking sign-in", then the email, never "Sign in";
  - the sync indicator appears only after checking;
  - nothing outside the right-hand group moves.

  Done in 8f9785f (prebuilt e2e 8/8 on chromium and mobile; a MutationObserver from the first parse records every header state).

- [x] T824 Without scripts and first-paint styles — FR-006, FR-007, FR-017, SC-008 · `apps/web/e2e/prebuilt/no-scripts.prebuilt-spec.ts`:
  - JavaScript disabled: the privacy policy is readable with working links, and the search page shows the scripts message (Chromium, Firefox, WebKit);
  - dark colour scheme with scripts blocked: dark background and text at first paint;
  - text is visible without waiting for a font.

  Done in 0bae053 (prebuilt e2e 16/16: four cases on chromium, mobile, firefox and webkit; the `<noscript>` message is found by its element, because Playwright's text locators skip `<noscript>`).

- [x] T825 Watchdog with `page.clock` — FR-013, US4 · `apps/web/e2e/prebuilt/load-failure.prebuilt-spec.ts`:
  - scripts blocked → the message after 10 s, not at 9.9 s, and Reload reloads;
  - usable within 10 s → never shown;
  - shown, then the app arrives → it goes away.

  Done in b281002 (prebuilt e2e 6/6 on chromium and mobile, 18/18 with `--repeat-each=3`; proves T814's watchdog and Reload).

- [x] T826 Versions: a page whose `main` 404s → exactly one reload, then a working page; a second failure → no loop, the FR-013 message — FR-018 · `apps/web/e2e/prebuilt/versions.prebuilt-spec.ts` — 6e139f3 (prebuilt e2e 4/4 on chromium and mobile, 12/12 with `--repeat-each=3`; proves T814's one reload)
- [x] T827 Accessibility of the page before takeover: axe with the scripts blocked, no serious or critical violation — SC-004 · `apps/web/e2e/prebuilt/a11y.prebuilt-spec.ts` — e7a0581 (prebuilt e2e 8/8: search page and policy, light and dark, chromium and mobile. Red first on `nested-interactive` (serious): Material's spinner host has `tabindex="-1"` inside the account button; it is now an inline SVG progressbar in both account buttons (account-menu unit 7/7; plan and `handoff/deviations.md`); whole prebuilt suite 58/58)
- [x] T828 No personal data — FR-005, SC-005 · `apps/web/e2e/prebuilt/no-personal-data.prebuilt-spec.ts`:
  - `/`, `/search` and `/privacy` are byte-identical for a signed-in context with a history, a signed-out context and a second context;
  - a scan for the test email, its phrases and the account and sync wording finds nothing.

  Done in db4dc28 (prebuilt e2e 4/4 on chromium and mobile; the signed-in context also sends a session cookie and holds a history).

- [x] T829 Regression: existing unit, node:test and e2e suites green with server rendering in `ng serve`, with only the Q4 address changes — FR-020 · `apps/web/e2e/*.e2e-spec.ts` (no edits beyond T805) — d1da14c (web unit 1274/1274 in 108 files, node:test 51/51, e2e 240/240 on chromium and mobile through `ng serve`, which now renders on the server; no e2e edits beyond T805. The run logs two `console.error`s that fail nothing: event replay refusing a `preventDefault` from Material's autocomplete keydown, and one Vite dev-server chunk fetch — `HANDOFF.md` Known issues)

## Measurement

- [x] T830 Probe and baseline — SC-002 · `apps/web/e2e/perf/first-page.perf-spec.ts`, `apps/web/angular.json`:
  - "usable" becomes `html[data-app-ready]` in `first-page.perf-spec.ts`;
  - a `csr` configuration (server rendering off) builds the same commit as the baseline;
  - the probe also records the shift between `data-app-ready` − 1 frame and + 1 s, which is the shift caused by takeover.

  Done in 42431b8 (`csr` = `server: false, ssr: false, prerender: false`, built by `pnpm --filter web build:csr` into the same `dist/web`, so the two builds are measured one after the other; plan updated).

- [x] T831 Measure on the audit's profile, median of 5, prerender build against the `csr` build, and record both in `HANDOFF.md` and the README — SC-001, SC-002, SC-003, FR-012. Targets:
  - **LCP ≤ 1.8 s**;
  - **usable ≤ 3.0 s and ≤ 5 % over `csr`**;
  - **CLS ≤ 0.02 until usable, 0 from takeover**.

  Done in 2dd572f, median of 5, prerender against `csr` of the same commit: **LCP 736 ms** (csr 2 840 ms; 1 round and 12.8 kB before it, csr 2 rounds and 236 kB) — met; **usable 2 821 ms** (csr 2 832 ms, −0.4 %) — met; **CLS until usable 0** — met; **takeover 0** — met. The probe's takeover window (ready − 1 frame … + 1 s) also catches 0.0004 from the account button itself turning "Account unavailable" at +850 ms (the account API is unreachable on this profile); that is inside the account area (FR-009) and the same in the csr build, so the probe reports it apart. Recorded in `README.md` and `HANDOFF.md`.

- [x] T832 On the throttled profile — SC-006, SC-007, FR-016 · `apps/web/e2e/perf/takeover.perf-spec.ts`:
  - 20 attempts typing "moon" as soon as the field shows: 20/20 keep it, one search each, 0 focus moves;
  - 20 signed-in loads: 0 show the sign-in offer, and the email appears no later than in the `csr` build.

  Done in 90bf7e3 (`pnpm --filter web perf:takeover`). SC-006: **20/20 kept "moon", 20/20 one search, 20/20 focus unmoved** (twice; every attempt typed before takeover) — met. SC-007: **0/20 sign-in offers** in every run — met. The email, with the preloads at the end of the body: median 2 713 / 2 712 ms against the csr build's 2 699 / 2 683 ms, 15–30 ms later (≈ 1 %) — missed, so T834. Loads are compared with `COMPARE_BASE_URL` (a second `serve-dist` on a copy of the csr build, loads alternating), because sequential runs drifted by up to 100 ms with the machine's load.

- [x] T833 Sizes: initial bundle (raw and transfer) against the 600 / 700 kB budget, and HTML of each prebuilt page, before and after; Lighthouse mobile on `/` ≥ 90 — FR-012, SC-004 · `README.md` performance table

  Sizes measured (a46dadb; before = `main` b4ecf67 built in this worktree): initial bundle 433.8 → **446.8 kB raw**, 114.8 → **120.2 kB transfer** (within 600 / 700); `/` and `/search` 95.5 kB raw / 12.8 kB brotli, `/privacy` 31.0 / 7.4, `index.csr.html` 19.0 / 3.8 (before: one `index.html`, 17.2 / 3.0). **Lighthouse mobile on `/`** (owner, 2026-12-06, "I'll run it myself"): Lighthouse 13.7.0, mobile form factor, headless Chrome with `--ignore-certificate-errors`, on this worktree's `pnpm build` served by `node e2e/perf/serve-dist.mts 4400` at `https://127.0.0.1:4400/` — **performance 100** (≥ 90, met), accessibility 100, LCP 0.8 s, CLS 0, TBT 40 ms. Run by the owner; the JSON report is kept outside the repository.

- [x] T834 If T831 misses a target: try critical CSS inline off, the preload set and `@defer (hydrate on …)` triggers (Q2, not chosen), one at a time, measured; the owner decides before any spec change — SC-001–SC-003 · `apps/web/angular.json` — 5582e38. T831 met every target; T832's SC-007 email time missed by 15–30 ms, so one knob from this list, the preload set, was tried and measured: the prebuilt pages' preloads moved to the top of `<head>`, `main` first (`scripts/first-page-preloads.mts` → `withHeadModulePreloads`, node:test 22/22, the four new cases red first). Email, alternating loads: 2 718 vs csr 2 732 ms and 2 737 vs 2 751 ms — met; first page unchanged (LCP 736 ms, usable 2 821 ms); prebuilt e2e 128/128 with `--repeat-each=2`. Critical CSS and `hydrate` triggers untouched; no spec change.

## Docs

- [x] T850 `apps/web/CLAUDE.md`: the server files, `playwright.prebuilt.config.ts`, `test:e2e:prebuilt`, and the rule "start-up code renders on the server without HTTP, storage or a window"; README stack and performance — plan «File structure» · `apps/web/CLAUDE.md`, `README.md` — deec145 (a «Prebuilt pages» section with the rules; README stack row, commands, and the performance tables from T831–T833)
- [x] T851 Spec and plan match the code (routes, file names, the T801 API names, the T806 preload outcome); plan → `Implemented`, spec → `Implemented`, `docs/specs/README.md` row — 424e812 (plan `Implemented`: routes, server files, T801 names unchanged, T806 and T834 preloads, the deviations of T804, T811, T813, T827. The spec stays `Approved`: FR-019, SC-009 and User Story 5 wait for `platform/pwa`, and `/qa` has not run; the owner moves it. Index row updated)
- [x] T852 `HANDOFF.md`: deviations, known issues (the PWA hand-off below), Done with the T831 numbers — cd6c011 (`handoff/deviations.md` 5 entries, `HANDOFF.md` Now and Known issues: the PWA hand-off, event replay's `preventDefault` error, Lighthouse not run, the account area's own 0.0004; `handoff/done.md` with the numbers)

## Verification

- [x] T860 Targeted tests of the touched files — search box, search page, privacy page, takeover, server guards, `scripts/*.spec.mts`, `test:e2e:prebuilt` (N/N) — run with each task above; together in T861
- [x] T861 `pnpm verify` once at the end — web 1274/1274, scripts 55/55, e2e 240/240, prebuilt e2e 64/64, build with the page checks green — run on 424e812 plus the journal of cd6c011 (also api 211/211 + e2e 116/116, contracts 50/50, live 2/2; format, lint, typecheck green; 4 min 37 s, one run, no retry)
- [x] T862 `/review` — findings fixed or answered — no CRITICAL/HIGH; owner 2026-12-06 (`handoff/decisions.md`): MEDIUM a privacy page without a header is now a page-check problem — 76c8957 (node:test 56/56); MEDIUM the merged server config tested as one, a real request stops the render — 0e8c9bf (red with the interceptor's report removed); LOW a throwing `destroy()` no longer hides the render error — 2a2b0ce (server error handler 5/5); `serve-dist` 404 for a missing asset, 127.0.0.1 only, security headers left to the real host — 9818e42 (prebuilt e2e 73/73). Event replay's console error accepted into Known issues — 92a6166. `pnpm build` with the page checks green
- [x] T863 `/qa docs/specs/platform/prerender/spec.md` — report path, BUGs fixed and re-tested — first run `.qa/reports/2026-12-06-platform-prerender.md` (commit 84dcb45): 3 BUG fixed, each with its test first — BUG 1 the focused look 750e5d2, BUG 2 the preloads on `/search/` and `/privacy/` aab5a13, BUG 3 the account area's box 1231ace; SC-005 and the measuring profile clarified in the spec 32e1270; `/nope` predates prerender (Known issues). Re-test `.qa/reports/2026-12-06-platform-prerender-retest.md`: clean, 0 BUG; its SPEC-GAP (the privacy page when the app never loads) answered by the owner ("Only the search page"): FR-013 and FR-014 changed c894668, the checking spinner stops at 10 s on both prebuilt pages 9b1d4de (prebuilt e2e `load-failure` 12/12)

## 2026-12-06 — FR-019, SC-009, User Story 5, built by `platform/pwa`

Owner, 2026-12-06: "A: index.csr.html for every address" — the worker answers every navigation with `index.csr.html`; prebuilt pages serve only pages that come from the network. FR-019, User Story 5 scenario 1 and SC-009 were reworded to match (c9d9454).

- [x] T870 The worker lists `/index.html`, `/search/index.html`, `/privacy/index.html` and `/index.csr.html`, answers navigations with `/index.csr.html`, and `index.preloadInitial` is on — FR-019 · `apps/web/ngsw-config.json`, `angular.json` — 9f4b106 on `feat/platform-pwa` (`ngsw.json` hashes all match after the preload step; prebuilt e2e 105/105 with workers blocked)
- [x] T871 The post-build steps run after `scripts/build.mts`, and the worker manifest is regenerated after them — FR-019 · `apps/web/package.json` — 8bc67cd, 9f4b106
- [x] T872 SC-009: repeat visit within 1 s and offline start within 2 s on the throttled mobile profile; 20 offline starts of a signed-in device with no "not signed in" — `e2e/pwa/measure.pwa-spec.ts`, `accounts-and-limits.pwa-spec.ts` — repeat visit median 0.34 s, offline start median 0.33 s; 20/20 signed-in offline starts never "not signed in"
- [x] T873 User Story 5: an offline start draws the search page from the device and the privacy policy is available (scenario 1), a signed-in device goes from checking to the account with "waiting — offline" (2), versions never mix (3, the PWA updates suite), a repeat visit stays under 1 s (4) — `e2e/pwa/*.pwa-spec.ts` — `pnpm --filter web test:e2e:pwa` green (see the PWA tasks T681–T685)

## 2026-12-06 — FR-001: no hint sentence, the "Images with polygons" control

Owner, 2026-12-06: "'Results appear as you type — no button, no Enter.' — I
would remove that, and add a separate search-history button next to the
clear button, so you know where polygons are already saved" — clarified as
"images with polygons"; the control is "Always shown, no count" (Q1 of
`annotations/annotated-images`), and the spec was "Approved, together with
those rules" (`handoff/decisions.md`). FR-001 changed: the prebuilt search
page has no hint sentence and shows the control at its final size, the same
for every visitor. The work is done on the `annotations/annotated-images`
branch.

- [x] T874 The hint sentence is gone from the prebuilt page; `checkSearchPage` refuses it; the first-page and takeover e2e pass without it — FR-001, FR-008 · done as [`annotations/annotated-images`](../../annotations/annotated-images/tasks.md) T900–T902 — 94378f8, fff9cd3, 0f8d8e1 (node:test 40/40, prebuilt first-page + takeover 18/18)
- [x] T875 The prebuilt page carries the "Images with polygons" control; `checkSearchPage` requires it; its box does not move at takeover; no image title or polygon count in the delivered pages — FR-001, FR-005, FR-008, SC-003, SC-005 · done as `annotations/annotated-images` T940–T941 — ad7a4d5, 00e8f5c (node:test 42/42, prebuilt suite 111/111)

## Open

- Every task is done (FR-019, SC-009 and User Story 5 by `platform/pwa`, 2026-12-06, section above). The PWA's `/qa` (three runs, 2026-12-06) covered them — FR-019's offline starts and SC-009 found nothing open — so the spec is `Implemented` (2026-12-06). ADR-0013 is `Accepted`. Nothing is open.
- ~~**FR-019, SC-009, User Story 5** cannot be built or measured until `platform/pwa` exists.~~ Done 2026-12-06. Prerender ships first (owner, 2026-12-05: "Prerender first, then PWA"), so the PWA branch does these. Owner decides, when it ships, how the worker serves the prebuilt pages.
  - List `/search/index.html`, `/privacy/index.html` and `/index.csr.html` in `ngsw-config.json`.
  - Decide how the worker serves navigations. The Angular worker serves one `index` for every address; the prebuilt search page served for `/privacy` would break hydration, and `index.csr.html` gives an offline start without a prebuilt page.
  - Set `index.preloadInitial: true` once `serviceWorker` is on.
  - Then run SC-009: repeat visit within 1 s, offline start within 2 s, 20 offline starts of a signed-in device with no "not signed in".
