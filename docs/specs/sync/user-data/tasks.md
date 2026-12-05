---
spec: ./spec.md
plan: ./plan.md
status: Done
owner: '@reddnick'
created: 2026-12-04
updated: 2026-12-05
branch: feat/sync-user-data
---

# Tasks: User Data Sync

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T403 Effective time + conflict + tests — FR-011 · apps/api/src/modules/sync/conflict.ts — a1b2c3d (api unit 24/24)`

Tier 2, owner 2026-12-03: "it would be good to integrate a backend … add
users, authorisation"; option A (the API holds accounts, sessions and
per-user sync of query history and polygons) and the eleven sync answers
(`HANDOFF.md` → Decisions). For the user: the same phrases and polygons on
every device they sign in on, offline work that is never lost, and nothing
changed for anyone who never signs in. Protocol:
[ADR-0009](../../../adr/0009-per-item-sync-with-server-rebased-change-times.md).

Order: API (needs only the built accounts API) → tier 1 seams (need
nothing) → sync web (needs the auth web half, its own tasks in
`docs/specs/auth/accounts/tasks.md`) → e2e → docs → verification. Every
code task carries its test, written first, named after the FR it proves.

## API

- [x] T400 Shared schemas: history and annotations entry schemas (+ `title?`, `changedAt?`) and the sync wire schemas + tests — FR-026 · «Open questions» 1 · `packages/contracts/` (owner's answer A, `@nasa-search/contracts`), `apps/web/src/app/features/{search,annotations}/data/*.schemas.ts` re-export — 0a67fc9 (contracts 35/35, web unit 476/476 unchanged, api unit 114/114, api e2e 42/42, web e2e 88/88; initial bundle 380.18 kB raw before and after)
- [x] T401 Constants, `SyncErrorCode`, request schemas for `@Body`/`@Query` — FR-026, FR-027 · `apps/api/src/modules/sync/sync.{constants,errors,schemas}.ts` — 289a659 (api unit 125/125; `image_id` without a maximum, limits re-exported from contracts, `apps/api` → `@nasa-search/contracts`, `dev:api` builds it first)
- [x] T402 Tables, migration `0001_sync`, `SyncRepository` (account-scoped queries, one transaction per push, `UNION ALL` pull) + tests — plan «Data model», FR-004, FR-023 · `apps/api/src/modules/sync/sync.{tables,repository}.ts`, `apps/api/drizzle/` — b69bac4 (api unit 138/138, repository 13/13; pull merges three `seq`-ordered runs instead of a hand-written `UNION ALL`; placeholder image rows for clears of unseen images; `sync.models.ts`)
- [x] T403 Effective time (rebase, clamp, `baseCursor` floor) and conflict decisions, pure + tests — FR-011, FR-012, FR-014 · ADR-0009 · `apps/api/src/modules/sync/{effective-time,conflict}.ts` — f5e053c (api unit 156/156, effective-time 5/5, conflict 13/13; a range clear removes ties too)
- [x] T404 `SyncService.push`: receipts, decisions, range clears, quota, caps of 100 phrases and 20 polygons + tests — FR-006, FR-012, FR-015, FR-019, FR-026, FR-027 · «Open questions» 2 (answer B) · `apps/api/src/modules/sync/sync.service.ts` — 6a0bbc5 (api unit 177/177, service 21/21, contracts 36/36; range clears answer without a record — contract change, `HANDOFF.md` → Deviations)
- [x] T405 `SyncService.pull`: pages by `seq`, `cursor-ahead`, data version checks + tests — FR-009, FR-026 · `sync.service.ts` — f3c0094 (api unit 184/184, service 28/28; the last page's cursor is the account's latest `seq`)
- [x] T406 Receipt sweep (hourly, 90 days) + tests — FR-015, FR-025 · `sync.service.ts` — 53cfdf1 (api unit 187/187, service 31/31)
- [x] T407 Controller, views, Swagger, `SyncModule`, `app.module.ts`, 512 kB JSON limit, `index.ts` — plan «API contract» · `apps/api/src/modules/sync/`, `apps/api/src/app.setup.ts` — a7a56e2 (api unit 187/187, api e2e 52/52 incl. docs 2 + body limit 2; Swagger converter for `zod/mini`, answers documented from the contracts' schemas)
- [x] T408 e2e sync: every op, 401 ×3, 422 with `details`, 409 ×3, 413, quota 500 + 1, receipts, isolation of two accounts, deletion erases every row — FR-003, FR-004, FR-015, FR-023, FR-026, FR-027, SC-007, SC-009 · `apps/api/test/sync.e2e-spec.ts` — 6d6f2fc (api e2e 73/73, sync 21/21; every answer parsed by the strict contract schemas)
- [x] T409 e2e convergence: User Story 5 scenarios 1–4 and 200 seeded random changes on three devices skewed −60/0/+45 min — FR-011, FR-012, FR-014, SC-004 · `apps/api/test/{sync-convergence.e2e-spec.ts, support/sync-device.ts}` — 455a0af, fix 42a842d (api e2e 82/82, convergence 9/9, api unit 190/190; seed 20261204 in the suite, 60 seeds green by hand; the run found a put older than a clear tombstoning a newer use — 7 of 30 seeds failed before 42a842d)

## Web — tier 1 seams

- [x] T410 Annotations model: `Polygon.changedAt`, `AnnotatedImage.title`, `at` on move and rotate, old saved data upgraded, stacking ties by `createdAt` then `id` + tests — FR-006, FR-007, FR-026 · `apps/web/src/app/features/annotations/{data,state,components}/` — 2854a0e (web unit 962/962, 11 new; `frameMeasured` carries the title too — Deviations)
- [x] T411 Annotations: `remoteApplied`, `gestureChanged` (canvas `interactionChanged`, release before the fact), `persist` saves `remoteApplied`, cross-tab `sync` waits for the gesture + tests — FR-010 · `apps/web/src/app/features/annotations/` — 2e7b91c (annotations unit 221/221, 14 new; an editor closed mid-gesture releases the gate)
- [x] T412 History: `remoteApplied`, `suggestionsToggled` (from `panelToggled`), cross-tab `sync` waits for the panel, `HISTORY_PROVIDERS` out of `SEARCH_ROUTES`, index exports + tests — FR-010 · `apps/web/src/app/features/search/` — 65dd5cc (search unit 243/243, 10 new; web unit 985/985; a page left with the panel open releases the gate)
- [x] T413 Parent route around every page with history, annotations and sync providers; lint zone `features/sync`; initial bundle measured before/after — plan «Web → Registration» · `apps/web/src/app/app.routes.ts`, `apps/web/eslint.config.mjs` (the `features/sync` lint zone landed early with T415, fc7a222) — f147ea4 (routes 3 new; web e2e 176/176 with the two-tab history test waiting for each panel to close; initial bundle 477.12 → 477.26 kB raw)

## Web — sync

- [x] T414 Core: `SYNC_CONFIG`, `PAGE_RETURN`, `NETWORK_ONLINE`, `SignOutChecks` + tests — FR-009, FR-016, FR-022 · `apps/web/src/app/core/{config,lifecycle,auth}/` — f7dd0fd (web unit 20 new)
- [x] T415 Models, `SyncApi` (validated responses), `toSyncFailure` + tests — FR-017, FR-024, FR-026 · `apps/web/src/app/features/sync/data/{sync.models,sync.api,sync-errors}.ts` — fc7a222 (web unit 25 new: sync-errors 12, sync.api 13; `features/sync` lint zone included)
- [x] T416 `SyncStorage`: meta, one key per outbox entry, staged combine + tests — FR-015, FR-018, FR-019 · `features/sync/data/sync-storage.ts` — 43416a8 (web unit 19 new: sync-storage 17, `BrowserStorage.keys` 2)
- [x] T417 `diffSnapshots` + tests (prefix replacement, eviction, rescale, clears, untracked actions) — FR-008, FR-013 · `features/sync/data/diff.ts` — af62033 (web unit 18 new)
- [x] T418 `applyRemote` + tests (pending items skipped) — FR-010, FR-011 · `features/sync/data/apply-remote.ts` — 55cfc34 (web unit 9 new: apply-remote 6, item-keys 3)
- [x] T419 `combine` + tests (sums, caps, union, order, frames, summary with titles) — FR-005, FR-006, FR-007, SC-002 · `features/sync/data/combine.ts` — 2f314b6 (web unit 19 new)
- [x] T420 `backoff` and `SyncLeader` (Web Locks, fallback) + tests — FR-016, FR-019 · `features/sync/data/{backoff,sync-leader}.ts` — 2bfddcb (web unit 10 new: backoff 4, sync-leader 6)
- [x] T421 Actions, reducer, selectors (`SyncPhase`, `selectSyncView`, `selectUserBusy`) + tests — FR-020, FR-027, SC-008 · `features/sync/state/` — 4b9b3a6 (web unit 46 new: reducer 35, selectors 11; web unit 950/950 after T414–T421, 784 before)
- [x] T422 Effects `start`, `track`, `push`, `pull`, `applyInbox`, `retry`, `status` + marble tests — FR-001, FR-008, FR-009, FR-010, FR-015, FR-016, FR-019, FR-020, FR-027 · `features/sync/state/sync.effects.ts` — 5726d7c (web unit 1033/1033; effects spec 30 against the real store, the retry a marble test; `outbox`, `SyncClock`, `ChangeIds`, `SyncAttempts`; `syncRequested`; sync only while the owner is signed in and the tab leads — Deviations), data version moved to the contracts 4914bb3
- [x] T423 Effects `reconcile`, `combine`, `otherAccount`, `signOutCheck`, `notify` + tests — FR-005, FR-007, FR-017, FR-018, FR-021, FR-022, FR-024 · `sync.effects.ts` — 5152cf6 (web unit 1064/1064, effects spec 55; combined changes carry the item's own time, `baseCursor` = the full pull's cursor — Deviations; `signInNeeded`, `storage-full`, `SyncDeviceCopy`, dialogs, notices)
- [x] T424 Sync indicator (four states, action, live label), sign-out and other-account dialogs, `@defer` in the shell + tests — FR-018, FR-020, FR-022 · `features/sync/components/`, `apps/web/src/app/app.component.html` — 9684bda (web unit 1079/1079: indicator 9, dialogs 2, `PAGE_RELOAD` 2; `@defer (when …)` instead of `on idle`, initial 485.88 → 487.35 kB raw — Deviations)
- [x] T425 e2e against a stateful mock: signing in turns sync on (FR-002), User Stories 1–6, SC-001, SC-003 (offline, reload, 20 changes once), SC-006 (zero requests signed out), SC-010, two pages of one profile (FR-019); one live spec with two contexts — `apps/web/e2e/{sync,sync-offline}.e2e-spec.ts`, `apps/web/e2e/live/sync.live-spec.ts` — 5c9fde9 (web e2e 196/196 on desktop + Pixel 7, sync 20; live 2/2; User Story 5 left to the API's convergence e2e, the drag race to unit tests — Deviations)

## Web — account seams (auth web half)

- [x] T426 The signed-out reason `deleted-here` keeps the deletion `way` in the session state + test — accounts FR-016, sync FR-021 · `apps/web/src/app/features/account/state/` — 5862e9a (account unit 249/249; done before T423, which reads it)
- [x] T427 `signOut$` asks `SignOutChecks.confirm()` before `DELETE /sessions/current`; a refusal cancels + test — FR-022 · `features/account/state/account.effects.ts` — 1e87286 (account unit 251/251; new `signOutCancelled` puts the operation back to idle)

## Performance

- [x] T428 Suggestion benchmark and drag perf re-run signed in with the outbox filling — FR-013, SC-005 · `suggest.spec.ts`, editor perf e2e — 9567d6c (signed in, 200 waiting, account silent: drag p95 17.4 ms max 18.0 ms vs 16.9–17.5 ms signed out; keystroke → painted frame p95 34.8 ms both ways, < 50 ms; `suggest.spec` 16/16)

## Docs

- [x] T430 Spec and plan match the code (routes, names, FRs); plan «As built» — plan — 1c90bbd (as-built notes landed with each task: T413, T422, T423, T424, T450, T452; the file list here; the spec's push-limit Edge Case and its Decisions row followed in 5b390f8)
- [x] T431 Privacy policy: image titles and frames are stored; the account's times are the server's — FR-003, FR-007 · `docs/specs/auth/accounts/privacy-policy.md` — 7f5b3fb (and the `/privacy` page: titles, frames, change times, removals kept for the account's life, receipts for 90 days, a minute's count of sends; account unit 251/251, e2e privacy + a11y 28/28)
- [x] T432 `HANDOFF.md`: the owner's answers, the parent-route deviation, known issues (no sync rate limit, tombstones kept for the account's life) — 8a46383 (the rate limit is no longer a known issue, T450; tombstones and the browser-suite gaps are)

## Review of the API half (2026-12-04, requested through the orchestrator)

The owner's words for these three are to be recorded in `HANDOFF.md` → Decisions by the owner or the orchestrator.

- [x] T450 Per-account push rate limit: `429 sync.too-many-pushes` with `Retry-After`, Swagger, env `SYNC_PUSHES_PER_MINUTE`; the web waits and retries + unit and e2e tests — plan «Edge cases & security» · `apps/api/src/modules/sync/sync-push-limiter.ts`, `features/sync/data/sync-errors.ts` — ac52a8b (api unit 198/198 then, limiter 5; api e2e 83/83 incl. the 429; web sync 233/233; the spec's Edge Case and the Decisions row followed in 5b390f8, once the owner confirmed them directly)
- [x] T451 Logs and nits: the receipt sweep logs the error, the exception filter keeps a safe message, a sweep heartbeat, `accountId` on refused versions, `decideClear` through `isClearedBy`, the synchronous-transaction comment · `apps/api/src/{common/filters,modules/sync}/` — 238acfd (api unit 201/201; `LogSafeError`)
- [x] T452 Effective time never after the push arrived, also for chained changes of one item in one push; ADR-0009 text; convergence with several seeds — ADR-0009, FR-011, FR-014 · `apps/api/src/modules/sync/effective-time.ts` — 41a3262 (api unit 204/204, api e2e 83/83; convergence green on 41 seeds: 20261204 and 1–40)

## Review of the web half (2026-12-04)

The owner's choices are in `HANDOFF.md` → Decisions (2026-12-04, "Hide the copy until sign-in" and the three fix sets) and in the spec (FR-017 and its Edge Case, changed 2026-12-04).

- [x] T460 FR-017 (changed): an expired session hides the account's copy until its owner signs in; work made meanwhile stays without an account and joins on sign-in (FR-005); a cold start already signed out hides by the stored owner; sync holds and releases the history and annotations gate + tests — FR-005, FR-007, FR-015, FR-017, FR-018 · `core/auth/device-copy-gate.ts`, `core/storage/browser-storage.ts`, `features/sync/{index.ts,data/device-copy.ts,state/}`, `app.routes.ts` — d36ddfc1, 106643fa (nothing queued while the gate is shut), e2e 9e6898c6 + e469549a (web unit 1103/1103 after d36ddfc1, 1126/1126 at the end; sync effects spec 63; device-copy 7 new; app.routes FR-017 cold start; e2e sync + history 60/60, account-area FR-017 40/40 on `--repeat-each=10`; reading of `unavailable` → shown — HANDOFF → Deviations T460)
- [x] T461 Storage and tabs: every failed write of sync's surfaces `storage-full`; `SyncLeader` survives a synchronous Web Locks throw; a follower drops its owner when another tab removed the copy; a push answer that acknowledges nothing is a logged failure with back-off + tests — FR-015, FR-016, FR-019, FR-020 · `features/sync/` — 268c1823 (web unit 1111/1111; `storageRefused` sticky storage-full, `status` says a refused meta once, empty push answer → `pushFailed: unavailable` with back-off, follower drops its owner, leader survives a synchronous throw)
- [x] T462 Initial bundle back near 477 kB raw (Zod helpers of the sync wire schemas out of `main`) — `packages/contracts`, `apps/web` — 6e624131 (initial 487.64 → 444.98 kB raw, 128.80 → 118.01 kB transfer; Zod only in a 55.6 kB lazy chunk; account DTO and error envelope by hand checks, `core/validation/checked.ts`; web unit 1121/1121)
- [x] T463 Small items: polygon id collision logged in the combine, indicator comment, `stage()` without its rollback, an image left without polygons by a remote removal, tier 1 `persist` reports a refused save + tests — FR-006, FR-010, FR-020 · `features/{sync,search,annotations}/` — 314bc99d (web unit 1125/1125; `collidingPolygonIds` logged, `stage()` one `trySet`, remote removal keeps the frame — documented and tested, indicator comment, tier 1 `persist` warns once per run of refusals)
- [x] T464 Convergence suite with several seeds, then `pnpm verify` once — convergence 16/16 on seeds 20261204, 1, 2, 3, 7, 42, 99, 1204; `pnpm verify` green at e469549a's tree: web unit 1126/1126, web e2e 196/196 (desktop + Pixel 7), live 2/2, api unit 204/204, api e2e 83/83, contracts 36/36; initial 444.98 kB raw (118.03 kB transfer)

## QA run (2026-12-04, `.qa/reports/2026-12-04-2033-sync-user-data.md`)

Its SPEC-CONFLICT and two SPEC-GAPs went to the owner; the answers are T480–T482.

- [x] T470 BUG 1 (High): a tab that does not lead asks the leader to sync when it opens or returns, so other devices' changes reach it within 5 s; one tab still sends — FR-009, FR-019 · `features/sync/data/sync-leader.ts`, `features/sync/state/sync.effects.ts`, `e2e/sync.e2e-spec.ts` — 47257bc (web sync unit 265/265; e2e "QA 2026-12-04 BUG 1" 1/1 chromium, failed at the return before the fix; that commit also carried T472's e2e, red until T472)
- [x] T471 BUG 2 (Medium): the back-off moves one step per retry made, not per failed request — 5, 10, 20, 40, 80, 160, 300 s — FR-016 · `features/sync/data/backoff.ts`, `features/sync/state/sync.effects.ts` — d1f2cb5 (web sync unit 259/259; the effects test saw 10, 40, 160, 300 s before the fix: the push and the pull of one retry each moved the step)
- [x] T472 BUG 3 (Medium): the first image over the quota is told once, by the tab the user is on, through the sync notices; the flag is set once it is shown — FR-027 · `features/sync/state/sync.effects.ts`, `e2e/sync.e2e-spec.ts`, `core/lifecycle/page-visible.token.ts`, `packages/contracts/src/limits.ts` — 772af5a (web sync + lifecycle unit 282/282; e2e "QA 2026-12-04 BUG 3" 1/1 chromium, red on the old effects)
- [x] T473 CONTRACT-DRIFT (Low): the pull's `limit` bounds and default in OpenAPI — plan «Swagger» · `packages/contracts`, `apps/api/test/` — b940c08 (api docs + sync e2e 36/36, docs e2e failed first; contracts 36/36; api `sync.schemas.spec` 6/6)
- [x] T474 Follow-up of T470/T472 found by `pnpm verify`: `askLeader` reads the session only once sync has started, and the quota notice only once something is held — on a route without the account state (`app.routes.spec`) the early read threw inside the store · `features/sync/state/sync.effects.ts` — 41690b8 (route + effects 80/80)

## Owner's answers to the QA spec items (2026-12-04)

The spec text and the Decisions row are the orchestrator's; these tasks change the plan, code and tests.

- [x] T480 FR-015 vs FR-016 ("10 s only after the device's network is back"): the 10 s count from the device's own connection returning (`online` event); an account back while the device stayed online is found by the FR-016 back-off — already so in the code; test named after it, plan row — FR-015, FR-016 · `features/sync/state/sync.effects.spec.ts` — 6cba2e1 (web sync effects 76/76; no code change)
- [x] T481 Bounds of synced items by the tier 1 rules ("Yes, from the tier 1 rules"), on the server and on the device reading pulls; 422 with field paths — FR-026 · `packages/contracts`, `apps/api/test/`, `features/sync/data/` — 3526947 (contracts 44/44; api unit 210/210, api e2e 108/108 incl. the 422 paths and the edges; web sync + annotations geometry + config 347/347; convergence 16/16 on seeds 20261204, 1, 2, 3, 7, 42, 99, 1204)
- [x] T482 First sign-in combine keeps a device polygon's colour and puts the device's polygons above the account's in their own order ("Keep the colour; the order — after the account") — FR-006 · `features/sync/data/combine.ts` — 99819c7 (web sync 271/271; combine 23/23, the new test failed first)
- [x] T483 Convergence with several seeds, then `pnpm verify` (run in parts) — convergence 16/16 on seeds 20261204, 1, 2, 3, 7, 42, 99, 1204; at 41690b8's tree: format, lint, typecheck green; web unit 1154/1154, web e2e 210/210 (105 desktop + 105 Pixel 7), live 2/2, api unit 210/210, api e2e 108/108, contracts 44/44; build green, initial 445.26 kB raw (118.00 kB transfer)

## A busy leader tab (owner 2026-12-04)

"Pause only for the tab with the action" — the spec text (FR-010) and the Decisions row are the orchestrator's; this task changes the plan, code and tests.

- [x] T490 A leader with the suggestions open or a gesture under way stores incoming records and moves the cursor at once; only its own display waits, and other tabs show them within 5 s — FR-010, FR-019 · `features/sync/state/`, `features/search/state/history.*`, `features/annotations/state/annotations.*`, `e2e/sync.e2e-spec.ts` — a80cb99 (web sync + search + annotations unit 754/754, the two new effects tests failed first; e2e "FR-010 (changed 2026-12-04)" 2/2 desktop + Pixel 7, red at the follower's 5 s before the fix; sync e2e specs 26/26)

## Re-review at 903a431 (owner 2026-12-05)

The owner chose these four from a re-review of the branch at 903a431; the spec text and the Decisions row are the orchestrator's.

- [x] T491 HIGH: a failed first-sign-in combine retries on the back-off — 5, 10, 20 … 300 s — moving one step when its timer fires, not every 5 s forever — FR-016 · `features/sync/state/sync.effects.ts` — 5c628be (web sync unit 274/274; the new effects test failed first: the second retry came after 5 s again)
- [x] T492 HIGH: a copy the browser cannot set aside at a session's end says storage is full instead of showing an empty device in silence; signing in again shows it, a reload tries again — FR-017, FR-020 · `features/sync/state/sync.effects.ts`, `features/sync/state/sync.reducer.ts` — 7dc3096 (web sync unit 276/276; the effects test failed first: no `storageRefused` after the refused hide)
- [x] T493 MEDIUM: the leader's meta write compares owner, cursor, state and last success directly — no `JSON.stringify` and no storage read after every sync action — and writes only on a real change — FR-019, FR-020 · `features/sync/state/sync.effects.ts` — ae33623 (web sync unit 277/277; the new test failed first: the stored meta was read after every sync action)
- [x] T494 A pull record this version cannot read is skipped and logged (seq, kind, reason — no content); the page envelope stays strict, the rest is applied and the cursor moves; a newer data version still asks to reload — FR-026 · `packages/contracts/src/sync.schemas.ts`, `features/sync/data/sync.api.ts`, `apps/api/test/sync.e2e-spec.ts`, `e2e/sync.e2e-spec.ts` — 11af6fe (contracts 47/47, the three new tests failed first; web sync unit 279/279, two of the new `sync.api.spec` tests failed first; api sync e2e 25/25 with a legacy 250-character image id among good records; web e2e "FR-026 (re-review 2026-12-05)" 2/2 desktop + Pixel 7, red before the fix with "Sync stopped — reload the page")

Verified at 11af6fe, `pnpm verify` run step by step: format, lint, typecheck green; unit contracts 47/47, api 210/210, web 1166/1166; api e2e 109/109; web e2e 214/214 (107 desktop + 107 Pixel 7); live 2/2; build green, initial 445.29 kB raw (118.09 kB transfer); convergence 16/16 on seeds 20261204, 1, 2, 3, 7, 42, 99, 1205.

## QA re-test (2026-12-05, `.qa/reports/2026-12-05-1330-sync-user-data-retest.md`)

The three BUGs of the re-test; its SPEC-GAP went to the owner.

- [x] T500 CRITICAL: another account signing in with several tabs open is asked about once, in the tab where it signed in; the leading tab acts on that answer, combines what was made meanwhile into the account with the "Added …" message (said in the tab the user sees) and the hidden copy leaves; nothing is removed twice — FR-005, FR-007, FR-017, FR-018, FR-019 · `features/sync/state/sync.effects.ts`, `features/sync/data/device-copy.ts`, `features/sync/data/sync.models.ts`, `features/sync/data/sync.schemas.ts`, `shared/ui/confirm-dialog/confirm-dialog.component.ts`, `e2e/sync.e2e-spec.ts` — d6808d1 (web sync unit 283/283 and confirm dialog 7/7 — the four new effects tests and the new dialog test failed first; e2e "QA 2026-12-05 BUG 1" 2/2 desktop + Pixel 7, red before the fix: the leading tab showed the question too)
- [x] T501 HIGH: another tab's sign-out, deletion or session end empties an open suggestion list at once — nothing of the account is listed, matched or saved again from it; ordinary changes from other tabs still wait for the list to close — FR-017, FR-021, SC-010 · `core/storage/browser-storage.ts`, `features/search/state/history.effects.ts`, `features/search/data/history-storage.ts`, `e2e/sync.e2e-spec.ts` — 928bfba (web sync + search + annotations + account + core storage unit 1041/1041; the new history effects and storage tests failed first; e2e "QA 2026-12-05 BUG 2" 2/2 desktop + Pixel 7, red before the fix: the other page still listed both phrases)
- [x] T502 LOW: after a throttled push (429 with `Retry-After`) the state says "retrying" until the push actually tries again — a pull meanwhile no longer shows "Sending…", and its success no longer cancels the push's retry — FR-016, FR-020 · `features/sync/state/sync.reducer.ts`, `features/sync/state/sync.effects.ts` — 95845b3 (web sync unit 285/285; the new reducer and retry tests failed first; the retry test "a success cancels the wait" now uses a pull's failure for the wait a page cancels)

## Owner's answer to the re-test SPEC-GAP (2026-12-05)

"Bound the times and clarify the text" — the spec text and the Decisions row are the orchestrator's.

- [x] T503 Every synced time is a whole number of ms ≥ 0 and at most one day ahead of the server's clock; a polygon is created no later than it last changed; violations are a 422 naming each field; a device a day ahead is applied; what the server stores and what a device sends always pass — FR-026 · `packages/contracts/src/sync.schemas.ts`, `packages/contracts/src/limits.ts`, `apps/api/src/modules/sync/sync.service.ts`, `apps/api/src/modules/sync/effective-time.ts`, `apps/api/src/modules/sync/sync.errors.ts`, `apps/api/test/sync.e2e-spec.ts`, `apps/api/test/support/sync-device.ts`, `features/sync/data/diff.ts` — 97e59f1 (contracts 50/50, the three new tests failed first; api unit 211/211, the new `rebase` test failed first; api sync e2e 28/28, the two new clock tests failed first; web sync + search + annotations unit 774/774, the new `toPolygonRecord` test written before the fix; convergence 16/16 on seeds 20261204, 1, 2, 3, 7, 42, 99, 1205 — it failed on 10 of 16 before the simulated device sent a polygon pulled from a faster clock created no later than changed, as the web device now does)

## Owner's answers to QA re-test 2 (2026-12-05, `.qa/reports/2026-12-05-1507-sync-user-data-retest-2.md`)

BUG 2 and SPEC-CONFLICT FR-014 / FR-026: "Limit after rebasing + queue". SPEC-CONFLICT on unreadable account data: "A log is enough, fix the edge case". The spec text and the Decisions rows are the orchestrator's.

- [x] T504 The one-day limit is checked on a change's time after the server rebases it onto its clock, not on the raw device times: a device whose clock is wrong by any amount syncs; only a change made more than a day after the push was sent (on the same device clock) is refused — FR-014, FR-026 · `packages/contracts/src/sync.schemas.ts`, `apps/api/src/modules/sync/sync.service.ts`, `apps/api/src/modules/sync/sync.errors.ts`, `apps/api/test/sync.e2e-spec.ts`, `apps/api/test/sync-convergence.e2e-spec.ts` — 9cc0717 (contracts 50/50, the rewritten `timesAhead` test failed first; api sync e2e 115/115, three tests failed first — a device two days fast refused, a change made more than a day after its send accepted, and the new convergence case with clocks two days fast and three days slow; the slow device re-sending a pulled phrase passed before and after, a guard on the choice to leave item times unrefused)
- [x] T505 A push the account refuses (422) takes the refused changes off the queue with a notice and sends the rest; the state never reads "Sending…" while nothing is sent — FR-015, FR-020 · `features/sync/state/sync.effects.ts`, `features/sync/state/sync.reducer.ts`, `features/sync/data/sync-messages.ts`, `features/sync/data/outbox.ts`, `features/sync/state/sync.actions.ts`, `e2e/sync.e2e-spec.ts`, `e2e/fixtures/sync-api.ts` — fe9a70a (web sync unit 299/299 — the three reducer tests, two push tests and the notice test failed first; e2e "QA 2026-12-05 re-test 2 BUG 2" 2/2 desktop + Pixel 7, red on the old effects and reducer with the mock refusing: no notice, the change kept)
- [x] T506 The spec's edge case on unreadable account data agrees with FR-026: skipped, logged, sync goes on — Edge Cases, FR-026 · `docs/specs/sync/user-data/spec.md` — 47ad712 (docs only; `.qa/specs/sync/user-data/spec.md` refreshed from it)

## Owner's answers to the T505 open points (2026-12-05)

"Yes, to the visible tab" (the refused-change and trim notices); "«Stopped — reload»" (a 422 that names no change).

- [x] T507 A 422 that names no change of the batch drops nothing: the changes stay queued and the state is "Sync stopped — reload the page", as before T505 — FR-015 (changed 2026-12-05) · `features/sync/data/outbox.ts`, `features/sync/state/sync.effects.ts` — 0c5a30f (web sync unit 299/299; the rewritten outbox and push tests failed first — the push test on the old rule saw the batch dropped and the next one sent)
- [x] T508 The refused-change notice and the trim notice ("Kept the 20 most recently changed polygons on: …") are said once, in the tab the user sees, carried there under keys of their own (never in the meta) — FR-015, FR-020 (changed 2026-12-05), «Open questions» 2 · `features/sync/data/sync-storage.ts`, `features/sync/data/sync.schemas.ts`, `features/sync/state/sync.effects.ts`, `e2e/sync.e2e-spec.ts` — 3751105 (web sync unit 306/306 — the two notify tests for a background leader and a page in front failed first, the four storage tests with them; e2e "owner 2026-12-05 (\"Yes, to the visible tab\")" 2/2 desktop + Pixel 7, red on the old notify: no notice on the page in front; the trim notice has no browser journey — the mocked account never trims)

## Verification

- [x] T440 Targeted tests of the touched files — `sync`, `history`, `annotations`, `account` (N/N) — sync 233/233, search (history) 243/243, annotations 221/221, account 251/251
- [x] T441 `pnpm verify` once at the end — web N/N, api unit N/N, api e2e N/N — green at 8a46383: web unit 1081/1081, web e2e 196/196 (desktop + Pixel 7), live 2/2, api unit 204/204, api e2e 83/83, contracts 36/36; initial bundle 487.38 kB raw (128.78 kB transfer)
- [x] T442 `/review` — findings fixed or answered — the final review covered 903a431..HEAD with typescript-reviewer, silent-failure-hunter and security-reviewer; security clean; one TypeScript MEDIUM (no e2e for the visible-tab notice) answered as already covered by `e2e/sync.e2e-spec.ts:495`; the six findings fixed (owner: fix all before the merge): a cursor-ahead pull keeps a failed push in view 43b7413, a notice the browser refuses to store and unreadable notices are logged 8a741da, replaced changes leave the queue after a refusal 5ac8561, the cross-tab key's comment 3b7f412, a push refused as a day ahead does not count against the rate limit (test) ed4fd23 — web unit 1229/1229, api e2e 116/116; each new test red first (the rate-limit test against the limiter moved first)
- [x] T443 `/qa docs/specs/sync/user-data/spec.md` — report path, BUGs fixed and re-tested — `.qa/reports/2026-12-04-2033-sync-user-data.md`, re-tests `2026-12-05-1330`, `-1507` (re-test 2), `-1700` (re-test 3: 1 Low, fixed in `75cc2fa`; FR-020 visible-tab check left to a manual two-window check, HANDOFF Known issues)

## Open

- «Open questions» 1 and 2 of the plan were answered by the owner on
  2026-12-04 — "The packages/contracts package" (A, T400) and "20 most recent +
  a message" (B, T404, T423); `HANDOFF.md` → Decisions, 2026-12-04.
- T413–T427 need the auth web half (`features/account`, its root state,
  `ACCOUNT_API_BASE_URL`, the session interceptor) built first; T410–T412
  and the API tasks do not.
