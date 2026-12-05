# Handoff

Last updated: 2026-12-05

The work journal. `docs/` says what the product must do; this file says what
was built, **why** it was built that way, and what is still wrong. Update it
as things happen — a decision when it is made, a deviation when it is taken.
Write what was decided and why, what broke and how it was found — not a
changelog; git already has one. When a section passes ~300 lines, move it to
`handoff/<section>.md` and leave a link here.

## Now

- `main`: tier 1 (`search/typeahead-results`, `search/query-history`, `annotations/polygon-editor`), `auth/accounts` and `sync/user-data` are Implemented and merged, with perf items 1–6 (item 7 dropped: "Keep the router") and the idle dialog prefetch. Next: `platform/pwa` and `platform/prerender` start from main (plans Approved on `docs/platform-pwa-plan` and `docs/prerender-spec`).
- `sync/user-data`: Implemented and merged into `main` 2026-12-05 after QA re-test 3 (one Low, fixed in `75cc2fa`) and a final `/review` of `903a431..` (six findings fixed, T442).
- `perf/lcp-waterfall` (merged into `main` 2026-12-05): perf items 1 and 4 built and measured (`pnpm --filter web perf:first-page`) — LCP 4956 → 2804 ms, usable 4950 → 2796 ms on the audit's mobile profile; still over the prerender spec's 1.8 s LCP, so the prerender decision (item 8) is next.
- `platform/pwa`: spec Approved (installation out of scope); its plan waits for tier 2, by the owner's decision.

## Decisions

In [`handoff/decisions.md`](handoff/decisions.md) (moved 2026-12-05 when the section passed ~300 lines).

## Deviations from the plan

In [`handoff/deviations.md`](handoff/deviations.md) (moved 2026-12-05 when the section passed ~300 lines).

## Known issues & debts

What is knowingly not done or not right, and what it would take.

- Git initialised but empty (2026-12-03) — impact: `simple-git-hooks` / commitlint are inactive until the first `pnpm install` after bootstrap — fix: T001 makes the first commit; hooks install with `prepare`
- No public deploy (owner: "not now", 2026-12-03) — impact: demo runs locally only — fix: Cloudflare Pages / Netlify for `apps/web`, a Node host for `apps/api`
- Capacitor postponed (owner: "postponing for now", 2026-12-03) — impact: none for the browser reference — fix: separate feature later, needs Xcode / Android Studio
- `scripts/bootstrap.sh` no longer runs `git init`; its closing message still says "First commit: git add -A && git commit …" — impact: none now that git exists — fix: wording
- FR-011 (browse cap message) is covered by reducer and component unit tests only — impact: no browser test of the cap — fix: an e2e would need 200 mocked pages, or a test-time `SEARCH_CONFIG` override through the environment
- Query history FR-025: two tabs that change the history within the same 250 ms debounce window — the last writer wins and the other change is lost (review HIGH answered, 2026-12-03; the spec's Assumptions state the limit) — impact: none for one person — fix: a merge with tombstones for removals, if tier 2 sync ever needs it
- Privacy policy: the operator contact is a placeholder (owner: "Keep the stub until deployment", 2026-12-04) — impact: none while there is no public deployment — fix: fill it in as part of the first deployment
- Query history: emoji count as word separators (QA SPEC-GAP, 2026-12-03; left as is — the spec's assumption treats symbols like punctuation) — impact: "🚀 launch" is found by "la", never by the emoji — fix: none planned
- QA SPEC-GAPs (2026-12-03): FR-007 has no user-visible surface (by design — query history consumes it); "leave the page and come back" (FR-021) has no in-app meaning while there is one route — impact: none for users — fix: revisit the wording when a second route exists
- The Material theme "resembles Aura" (emerald primary, slate surfaces, 6 px corners); Material's component shapes still read as Material — impact: cosmetic — fix: further `mat.*-overrides` in `src/styles.scss` if the owner wants it closer
- Query history e2e SC-006 asserts click-to-request < 100 ms measured inside the page (review LOW, 2026-12-03) — impact: a CI machine under heavy load could trip it although the pause is 300 ms — fix: widen to < 200 ms if it ever flakes; the assertion's job is to prove the pause is skipped, not to benchmark
- Query history: `SearchBoxComponent.onPicked` leaves the `value` model to the page on purpose (review MEDIUM answered, 2026-12-03) — impact: a consumer that ignores `suggestionPicked` would see a stale model behind a native input Material already filled — fix: none planned; the page is the only consumer and the component says so in code
- Query history: removing one suggestion is a pointer hit area or Shift+Delete on the highlighted option; the shortcut is named only in the suggestion panel's `aria-label` (2026-12-03) — impact: keyboard users without a screen reader have no visible affordance — fix: a one-line hint under the panel or in the empty-field hint, if QA or the owner asks
- Polygon editor pure modules (branch `feat/annotations-polygon-editor`, 2026-12-03): the subagent's plan deviations are recorded under Deviations below from its report, not yet written into `docs/specs/annotations/polygon-editor/plan.md` — impact: plan drift until the UI tasks land — fix: § As built when the feature is implemented
- SC-004 is measured with `requestAnimationFrame` deltas, which are vsync-bound (16.7 ms at 60 Hz) — impact: the spec's literal "95 % under 16 ms" cannot be read from that method; the perf test asserts no dropped frame (max < 33 ms) and p95 < 20 ms, measured p95 17.4 ms — fix: a long-animation-frame observer if a stricter reading is ever needed
- `auth/accounts` attempt limits live in process memory (2026-12-04) — impact: an API restart lifts every per-email pause and per-source window early; one process only — fix: an `attempts` table swept by the same FR-024 job, if the API ever runs as several processes
- `auth/accounts` web half not planned yet (2026-12-04) — impact: the API is reachable only through Swagger on `/docs`; FR-006, FR-009, FR-014, FR-023, SC-001, SC-008 untested — fix: plan «Web» + tasks, then `/qa docs/specs/auth/accounts/spec.md`
- `e2e/annotations.e2e-spec.ts` › SC-007, FR-031 (keyboard nudge) failed once on chromium inside a full `pnpm verify` (2026-12-04, `feat/sync-user-data`, T400): the stored first vertex stayed at x 200 instead of 210 within the 5 s poll; 10/10 green alone (`--repeat-each=5`) and green on the next full run — impact: an occasional red `verify`; fix: find what the nudge's persist waits on under load (debounce vs. key-up flush) before it becomes a habit to re-run
- `auth/accounts` web: the start-up session check runs on every page, so the perf Playwright config (`playwright.perf.config.ts`, not in `pnpm verify`) meets a missing API and shows "Account unavailable" in the header (2026-12-04) — impact: none on the measured frames — fix: switch the perf specs to `e2e/fixtures/test.ts` if a perf run ever asserts on the header
- ~~`auth/accounts` sign-out keeps the device's history and polygons today~~ — resolved on `feat/sync-user-data` (T423, 2026-12-04): signing out of the owner's session removes the history, the polygons, the outbox and sync's meta (FR-021, SC-010; e2e `sync.e2e-spec.ts` › FR-021)
- `auth/accounts` web: the search page focuses its field once its lazy chunk has rendered; a click on the header's account button in the first instant after a cold load can lose focus to that field when the menu closes (2026-12-04, seen in the keyboard e2e) — impact: one Tab for a keyboard user right after load — fix: the search page could skip its autofocus when focus is already inside the header
- `apps/api/tsconfig.build.tsbuildinfo` is tracked in git since the bootstrap commit, and every `pnpm --filter api build` rewrites it (2026-12-04, seen in T409's final run; restored by hand) — impact: a dirty tree after each build — fix: `git rm --cached` it and add `*.tsbuildinfo` to `.gitignore`
- Query history FR-025 with the sync gate (T412/T413, 2026-12-04): a tab whose suggestion panel is open shows another tab's history change only when the panel closes — also signed out, because the tier 1 cross-tab `sync` effects wait for the same gate as sync's inbox (sync plan «Applying remote records»: the follower tab of a signed-in profile receives the account's records through storage events, FR-010). The spec's words ("an open page MUST show the changed history without a reload") still hold; `e2e/history.e2e-spec.ts` › FR-025 now closes the panel before it checks — impact: a stale suggestion may be picked in a tab left with its panel open — fix: gate the cross-tab re-read only while signed in, if the owner prefers the tier 1 timing
- ~~Sync effects (T422, 2026-12-04) put the wire schemas' Zod schema kinds (discriminated unions, UUIDs, literals, enums, defaults, pipes) into the initial bundle: 477.26 → 485.88 kB raw (126.76 → 128.53 kB transfer). No sync source is in `main`; esbuild keeps each Zod module whole in the chunk that first needs it, and `main` already holds Zod's core for the account and error-envelope schemas — impact: +8.6 kB raw on first load for every visitor — fix: a lighter account validation without Zod in `main`, or `/* @__PURE__ */` annotations in `packages/contracts` so the API-only schemas (`pushChangesSchema`, `pullQuerySchema`) drop out of the web build (a part of the cost)~~ — resolved on `feat/sync-user-data` (T462, 2026-12-04): the account DTO and the API error envelope use hand checks, Zod is in lazy chunks only; initial 487.64 → 444.98 kB raw (128.80 → 118.01 kB transfer)
- Sync tombstones are kept for the account's life (ADR-0009, FR-012, FR-025): every phrase and polygon ever removed leaves a row of about 100 bytes, the phrase's text included (the privacy policy says so, T431) — impact: storage grows with removals; the push rate limit (T450) bounds the speed, not the total — fix: pruning would let a device back from a long absence resurrect removed items; a per-account cap on tombstones with a "too old, pull everything" answer would be the next step
- Sync, browser suite gaps (T425): User Story 5 (conflicts between devices) runs only in the API's convergence e2e, and FR-010's "a remote change during a drag lands after pointer-up" only in unit tests (`sync.effects.spec`, the canvas spec) — impact: a regression in the browser wiring of the gate would surface in QA, not in `pnpm verify` — fix: a two-context e2e that pulls while a drag is held
- Sync, the account's quota and FR-027's notice are unit-tested and API-e2e-tested; no browser journey fills 500 images (T425) — impact: the "waiting — over the quota" indicator state is proven by the indicator spec only — fix: a mock with `quotaLimit: 1` and two images
- Sync, cross-tab sign-in question (T500, 2026-12-05): the question about the device's copy is asked only in the tab where the session began — impact: if that tab closes before it is answered, the other tabs keep waiting until they reload, which asks again — fix: a follower that sees the asking tab's lock released takes the question over
- Sync, polygons on sign-out elsewhere (T501, 2026-12-05): the annotations' cross-tab `sync` still waits for a gesture under way — impact: a polygon of the account can stay on screen in a tab until pointer-up (seconds) after another tab signed out — fix: apply a removal at once there too, like the history does, aborting the gesture
- Sync, clock bounds (T503, 2026-12-05): ~~the API refuses times more than a day ahead of its clock — impact: a device whose clock runs more than a day ahead cannot push (shown as `rejected`, "reload") until its clock is right~~ — resolved by T504 (2026-12-05): the limit is on rebased change times, so any device clock syncs. Still open: a push answer carrying a record stored before T503 with a time outside the rules is read whole and stops that push as unreadable — fix: read a push answer's records one by one, as a pull page is (T494)
- Sync, FR-020 "said once, in the tab the user is looking at" (QA re-test 3, 2026-12-05): QA could not check it in a real multi-window browser, because automation reports every tab as visible; it passed with hidden tabs emulated (`visibilityState` overridden) — impact: the notice's choice of tab is unproven with two real windows side by side — fix: a manual check with two real browser windows
- Web e2e, annotations under the full parallel run (2026-12-05): two different `annotations.e2e-spec.ts` tests (`:265` FR-005, `:232` FR-007, chromium) each failed once in a `pnpm verify` on a `expect.poll` of the stored polygons timing out, and passed 3/3 alone — impact: an occasional red `pnpm verify` unrelated to the change — fix: give those polls a longer timeout or wait for the stored write the way `821ef0c` did for another annotations test

## Environment traps

Something that cost time and will cost it again.

- Local `node -v` is 20.10.0 while `.nvmrc` says 24 and `engines` says ≥22.22 — Angular 22 will refuse to install/build — run `nvm install 24 && nvm use` before scaffolding
- Git hooks (`simple-git-hooks` → lint-staged, commitlint) are spawned by git with the shell's default Node 20 and crash on `util.styleText` (2026-12-03, seen from a subagent worktree where `PATH=` prefixes before `git` are refused) — `source ~/.nvm/nvm.sh && nvm use` in the same shell before `git commit`; a commit made with `--no-verify` must be followed by `prettier --check` and `commitlint --edit` by hand
- `mat-autocomplete` turns the input into `role="combobox"`: Playwright `getByRole('searchbox')` stops matching the search field the moment the panel is attached (2026-12-03) — query `combobox`
- Playwright `page.addInitScript` runs on **every** navigation, including `page.reload()`: a seeding script must check the key is absent, or the reload silently resets what the test just persisted (2026-12-03)
- `pnpm verify` ran the api and web e2e suites in parallel (`pnpm -r run test:e2e`); under that load the typeahead's SC-002 (10 characters at 200 ms, 300 ms pause → 100 ms of slack) saw one 300 ms gap and made a second request — 1 failure in 6 full runs on 2026-12-03, 0 in 101 isolated or Playwright-only runs — `test:e2e` now runs workspaces one at a time (`--workspace-concurrency=1`); if it recurs, the test's typing delay (not the app) is the knob
- `MatDialogRef.afterClosed()` emits only after the exit animation; `beforeClosed()` emits synchronously inside `close()` (2026-12-03, Material 22.3) — a decision that must survive an immediate reload is taken from `beforeClosed`
- A debounced write to `localStorage` needs a flush on `pagehide` / `visibilitychange` → hidden, or a change made just before a reload or tab close is lost (QA re-test, 2026-12-03) — `core/lifecycle/page-leave.token.ts` (`PAGE_LEAVE`) is the shared signal; the polygon editor's persistence should use it too
- Git worktrees share ports: a Playwright run in one worktree reused the `ng serve` another worktree had left on :4300 (`reuseExistingServer`), so it tested the other branch's code and failed for no reason in this one (2026-12-03) — `playwright.config.ts` never reuses now; a busy port fails loudly
- `MockStore.overrideSelector` sets the result on the global selector for good; with shared module state across spec files it leaked into `search.selectors.spec` once new files changed the order (2026-12-03) — every spec that overrides selectors calls `store.resetSelectors()` in `afterEach`
- A Material dialog scales in (`mdc-dialog--opening`); coordinates taken during the animation are off by the scale — wait for the class to go before measuring or clicking by position (2026-12-03, polygon editor e2e)
- Opening a CDK dialog blocks page scroll, which can shift the page behind it and count as a layout shift — measure CLS from after the dialog is open (2026-12-03)
- `element.focus()` scrolls by default; on a pointer press inside a dialog use `focus({ preventScroll: true })` (2026-12-03, polygon editor)
- `vi.stubGlobal('requestAnimationFrame', …)` also captures Angular's own zoneless scheduling; count your draws (calls on the fake context), not the queued frames (2026-12-03)
- axe `nested-interactive` flags any natively focusable element inside `role="option"` even with `tabindex="-1"` and `aria-hidden="true"` (2026-12-03) — a pointer hit area inside an option must be a non-focusable element
- NASA image assets (`images-assets.nasa.gov`) send no `Access-Control-Allow-Origin` — drawing them into a canvas taints it — render the photo as `<img>` and keep the canvas as a transparent overlay for polygons only
- NASA search API refuses to page past 10 000 results (`page × page_size > 10000` → `{"reason":"Maximum number of search results have been displayed…"}`) — cap batch pagination at `min(total_hits, 10000)`
- NASA asset `href`s may contain spaces (6 of 100 sampled) — pass them through `encodeURI` before use
- `~medium` variant exists for only 14 of 100 sampled items (`~small` 75, `~large` 10, `~thumb` and `~orig` 100) — pick the dialog image by preference order, do not hard-code a variant
- `pnpm --filter web test -- --include …` fails with "Unknown argument: watch" — pnpm's `--` forwarding confuses the Angular CLI parser — run `pnpm --filter web exec ng test --watch=false --include '**/x.spec.ts'` instead
- Vitest exits 1 with every test green when jsdom throws after a test (`el.scrollTo is not a function` from the CDK viewport) — look for "Unhandled Errors" above the summary — `src/test-setup.ts` stubs the missing DOM APIs
- commitlint rejects a subject that starts with a capital letter (`subject-case`) — write `feat(web): app error type…`, not `feat(web): AppError…`
- A Playwright upgrade needs its own browser build (`chromium_headless_shell-1255` for 1.65) — `pnpm --filter web exec playwright install chromium` once per version
- NgRx 22: `createEntityAdapter<T>({ selectId: r => r.id })` leaves `r` implicitly `any` — annotate the parameter; `createFeature` cannot type a union state — use `createReducer` + `createFeatureSelector`; `inject(Actions)` is `Actions<any>` — do not annotate the effect's default parameters or `no-unsafe-assignment` fires
- `page.evaluate(fn, a, b)` takes one argument — wrap several in an object
- Installing a package while `/qa` runs against `pnpm dev:web` makes Vite reload the tab mid-test (the QA report's "spontaneous reload" at 17:27 was `pnpm add @angular/material`) — do not touch `node_modules` or imported files while QA runs
- PrimeNG ≥ 22 is not MIT: `LICENSE.md` in the package is the PrimeUI License and `primeng-license.mjs` shows a banner without a key — check the licence file of a UI library, not npm's `license` field (it said "SEE LICENSE IN LICENSE.md" for the MIT versions too)
- The `@angular/material:theme-color` schematic takes kebab-case flags and joins `--directory` without a slash (`src/styles_theme-colors.scss`) — move the file
- `better-sqlite3` is a native module: pnpm runs its install script only because `pnpm-workspace.yaml` lists `better-sqlite3: true` under `allowBuilds` (2026-12-04); a Node major upgrade needs a release with matching prebuilds. Drizzle's stable 0.45 has no `node:sqlite` driver (only 1.0 RCs do) — ADR-0006
- `drizzle-kit generate` writes `apps/api/drizzle/meta/*.json` in its own format; the folder is in `.prettierignore` so `format:check` does not fight the generator (2026-12-04)
- Real scrypt cost is ~190 ms per hash: tests override `PASSWORD_HASH_COST` with N = 2^10 (`test/support/auth-kit.ts`); a new test app that forgets it makes the e2e suite crawl (2026-12-04)
- `packages/contracts` is consumed from its built `dist/`, not its source (2026-12-04): `pnpm install` builds it (`prepare`), and the root `lint`, `typecheck`, `test`, `test:e2e` and `dev:web` run `pnpm build:contracts` first; after editing `packages/contracts/src` outside those scripts (an app's own `pnpm --filter web test`, the IDE), run `pnpm build:contracts` or keep `pnpm --filter @nasa-search/contracts dev` watching, or the app sees the old schemas
- `ng serve` pre-bundles `@nasa-search/contracts` into `apps/web/.angular/cache/…/vite/deps` and keeps that copy after `pnpm build:contracts`: a new export (here `SYNC_DATA_VERSION`) is "not provided" and the app boots blank — every e2e then times out on the search field (2026-12-04, T425) — delete `apps/web/.angular/cache` after changing the contracts' exports
- Playwright's `getByRole('button', { name: 'Sign in' })` matches by substring: the sync indicator's "Sync: Sync paused — sign in again" made it ambiguous on the sign-in page (2026-12-04, T425) — `exact: true` for short button names

## Done

In [`handoff/done.md`](handoff/done.md) (moved 2026-12-05 when the section passed ~300 lines).
