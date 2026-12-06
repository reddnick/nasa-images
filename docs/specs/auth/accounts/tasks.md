---
spec: ./spec.md
plan: ./plan.md
status: Done
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-06
branch: feat/auth-accounts
---

# Tasks: Accounts

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T310 Schemas + tests — FR-002 · apps/api/src/modules/auth/auth.schemas.ts — a1b2c3d (api unit 12/12)`

Tier 2, owner 2026-12-03: "it would be good to integrate a backend … add
users, authorisation"; option A (the API holds accounts, sessions and
per-user sync); SQLite via Drizzle; the ten accounts answers; and the
forgotten-password deletion from a signed-in device. For the user: an
account to sync their history and polygons across devices, with nothing
in the app requiring it. This checklist covers the **API half** and the
shared API foundation; the web half is planned in plan «Web» and listed
in «Web» below (added 2026-12-04). Branch: `feat/auth-accounts`.

Order: Foundation → auth building blocks → services → HTTP → e2e. Every
code task carries its test, written first, named after the FR it proves.

## Foundation

- [x] T300 Dependencies (`drizzle-orm`, `better-sqlite3`, `drizzle-kit`), `allowBuilds`, env schema + typed config + `.env.example` — plan «Configuration» · `apps/api/package.json`, `pnpm-workspace.yaml`, `apps/api/src/config/` — 2c5aa0b (api unit env.schema 3/3)
- [x] T301 `AppException`, common error codes, `GlobalExceptionFilter` + tests, `ResponseInterceptor`, `Clock`, `app.setup.ts`, `main.ts` with Swagger; sample controller removed — plan «Shared API foundation» · `apps/api/src/common/`, `apps/api/src/app.setup.ts` — 57e6300 (api unit filter 6/6, app.setup 2/2)
- [x] T302 Database module (`better-sqlite3`, pragmas, migrations at start-up), `drizzle.config.ts`, health module, e2e test support + `health`/`foundation` e2e — plan «Shared API foundation» · `apps/api/src/database/`, `apps/api/src/modules/health/`, `apps/api/test/` — d223541 (api e2e health 1/1, foundation 5/5)

## Auth building blocks

- [x] T310 Constants, error codes, request schemas + tests — FR-002, FR-003, FR-017 · `apps/api/src/modules/auth/auth.{constants,errors,schemas}.ts` — 0c96efc (api unit auth.schemas 16/16)
- [x] T311 `PasswordHasher` (scrypt, self-describing string, `needsRehash`) + tests — FR-018 · ADR-0008 · `apps/api/src/modules/auth/passwords/password-hasher.ts` — 31dbef9 (api unit password-hasher 9/9)
- [x] T312 Common-password list, `PasswordPolicy` + tests, regeneration script — FR-003 · `apps/api/src/modules/auth/passwords/`, `scripts/build-common-passwords.mjs` — 6e75b13 (api unit password-policy 4/4)
- [x] T313 `AttemptLimiter` + tests (pause, per-source windows, in-flight, sweep, SC-006 bound) — FR-011, FR-019, FR-024, SC-006 · `apps/api/src/modules/auth/limits/attempt-limiter.ts` — adf6581 (api unit attempt-limiter 16/16)
- [x] T314 Tables, first migration, entities, repositories — plan «Data model», FR-021 · `apps/api/src/modules/auth/auth.tables.ts`, `*.entity.ts`, `*.repository.ts`, `apps/api/drizzle/` — 54a862d (api unit account.repository 3/3)
- [x] T315 Session cookie: token, value format, parsing, options + tests — FR-020 · ADR-0007 · `apps/api/src/modules/auth/session-cookie.ts` — 6bdcedb (api unit session-cookie 13/13)

## Services

- [x] T316 `CredentialCheck` (gated password check, dummy hash) + tests — FR-011, FR-012 · `apps/api/src/modules/auth/credential-check.ts` — 7e0c72f (api unit credential-check 7/7)
- [x] T317 `SessionService` (sign-in, authenticate, sign-out, sign-out-others, sweep) + tests — FR-007, FR-008, FR-010, FR-012, FR-013 · `apps/api/src/modules/auth/session.service.ts` — 11f30e7 (api unit session.service 15/15)
- [x] T318 `AccountService` (sign-up, me, change password, delete with password or email) + tests — FR-001–FR-004, FR-015–FR-017, FR-019 · `apps/api/src/modules/auth/account.service.ts` — 3764261 (api unit account.service 14/14)

## HTTP

- [x] T319 `SessionGuard`, `@CurrentSession()`, controllers, `AccountView`, `AuthModule`, Swagger, `index.ts` — plan «API contract» · `apps/api/src/modules/auth/` — 993bdb1, f1a1fa4 (Swagger 422 fix); smoke run on :3999 — health, sign-up, /docs-json
- [x] T320 e2e accounts: sign-up, me, change password, delete ×2 — FR-001–FR-004, FR-015–FR-019, SC-003, SC-007 · `apps/api/test/accounts.e2e-spec.ts` — 084578b (api e2e accounts 19/19)
- [x] T321 e2e sessions: sign-in, limits, sign-out, sign-out-others, expiry, cookie flags — FR-007, FR-008, FR-010–FR-013, FR-020, SC-004, SC-005 · `apps/api/test/sessions.e2e-spec.ts` — 1dd977f (api e2e sessions 13/13)

## Web

Planned 2026-12-04 (plan «Web»). Branch: `feat/auth-accounts`, with the
API half (owner, 2026-12-04: "Yes, I approve, start"). Order: foundation → data → state
→ UI → e2e → docs. The six UI questions were answered by the owner on
2026-12-04 (plan «Web › Owner questions (web)», `HANDOFF.md` →
Decisions); the tasks below follow those answers. Every code task carries its test, written first, named
after the FR it proves.

### Web foundation

- [x] T350 Dev proxy (`proxy.conf.mjs`, `angular.json` `proxyConfig`), `environment.accountApiBaseUrl`, `ACCOUNT_API_BASE_URL` token — plan «Web › Dev setup», «Configuration» · `apps/web/proxy.conf.mjs`, `apps/web/angular.json`, `apps/web/src/environments/environment.ts`, `apps/web/src/app/core/config/account-api-base-url.token.ts` — fd4627c (web unit account-api-base-url.token 1/1)
- [x] T351 Error interceptor reads the API error envelope: `apiCode`, `fieldIssues`, `retryAfterSeconds` on `AppError`; NASA errors unchanged + tests — FR-011, FR-022 · `apps/web/src/app/core/error/app-error.ts`, `apps/web/src/app/core/http/{api-error.schemas.ts,error.interceptor.ts}` — ad587ef (web unit error.interceptor 18/18)
- [x] T352 `SessionEvents` + `session.interceptor.ts` (`REPORTS_SESSION_LOSS` context token), registered between cache and error + tests — FR-010, sync FR-017, sync FR-024 · `apps/web/src/app/core/auth/session-events.ts`, `apps/web/src/app/core/http/session.interceptor.ts`, `apps/web/src/app/app.config.ts` — d392865 (web unit session.interceptor 5/5, session-events 2/2)
- [x] T353 Devtools action sanitizer redacting password fields + test — FR-018 · `apps/web/src/app/core/store/devtools-sanitizer.ts`, `apps/web/src/app/app.config.ts` — 80b6643 (web unit devtools-sanitizer 4/4)

### Web data

- [x] T354 Models, `accountDtoSchema` + envelope, mapper + tests — FR-021 · plan «Web › HTTP and error mapping» · `apps/web/src/app/features/account/data/account.{models,schemas,mapper}.ts` — 5c72127 (web unit account.schemas 8/8, account.mapper 1/1)
- [x] T355 `AccountApi`: seven methods, `withCredentials`, timeout, `204`, schema failure + tests — plan «API contract» · `apps/web/src/app/features/account/data/account.api.ts` — 24db588 (web unit account.api 12/12)
- [x] T356 `toAccountError`, `account-messages.ts`, form validators + tests — FR-002, FR-003, FR-004, FR-011, FR-012, FR-017, FR-019, FR-022 · `apps/web/src/app/features/account/data/{account-errors,account-messages,account.validators}.ts` — 6d2e18e (web unit account-errors 19/19, account.validators 15/15)

### Web state

- [x] T357 Actions, reducer (session union + six operations), selectors + tests — plan «Web › State» · `apps/web/src/app/features/account/state/account.{actions,reducer,selectors}.ts` — 9ec8073 (web unit account.reducer 39/39, account.selectors 11/11)
- [x] T358 Effects: start-up check, sign-in/up with cancel and re-check and the blocked-cookie check (sign-in fails with a message to allow cookies), sign-out, sign-out-others, change password, delete, navigation with a checked `returnUrl` + marble tests — FR-001, FR-007–FR-010, FR-013, FR-015–FR-017 · `apps/web/src/app/features/account/state/account.effects.ts`, `apps/web/src/app/features/account/guards/return-url.ts` — 7294e4a (web unit account.effects 28/28, return-url 14/14, account.reducer 41/41)
- [x] T359 Effects: cross-tab broadcast and listen, `sessionLost`, notices + tests — FR-010, sync FR-017, sync FR-024 · `apps/web/src/app/features/account/state/account.effects.ts` — 81c8464 (web unit account.effects 44/44 (16 new))
- [x] T360 `ACCOUNT_PROVIDERS` at the root, `index.ts`, lint zone — plan «Web › Lint zone» · `apps/web/src/app/features/account/index.ts`, `apps/web/src/app/app.config.ts`, `apps/web/eslint.config.mjs` — ba46485 (web unit account.providers 1/1; lint zone green)

### Web UI

- [x] T361 Presentational components: password field, forgotten-password note, form error summary + tests — FR-003, FR-014, FR-018, SC-008 · `apps/web/src/app/features/account/components/` — 5b2ea16 (web unit password-field 5/5, forgotten-password-note 5/5, form-error-summary 2/2)
- [x] T362 Account menu in the header — one menu button: "Not signed in" or the email — fed by `selectAccountHeader` + tests — FR-009, FR-010 · `apps/web/src/app/features/account/components/account-menu/`, `apps/web/src/app/app.component.{ts,html}` — aa211ca (web unit account-menu 5/5, app.component 5/5)
- [x] T363 Guards, `ACCOUNT_ROUTES` (`/account`, `/account/sign-in`, `/account/sign-up`), `app.routes.ts` + tests — plan «Web › Domain and routes» · `apps/web/src/app/features/account/guards/`, `apps/web/src/app/features/account/account.routes.ts`, `apps/web/src/app/app.routes.ts` — 410a96b (web unit account.guards 7/7, account.routes 4/4; page shells filled by T364–T368)
- [x] T364 Sign-in page (own route, links to sign-up), four states + tests — FR-007, FR-011, FR-012, FR-014, FR-019, FR-022 · `apps/web/src/app/features/account/pages/sign-in/` — f1366f6 (web unit sign-in.page 10/10)
- [x] T365 Sign-up page (own route, links to sign-in; policy link opens in a new tab), four states + tests — FR-001–FR-004, FR-006, FR-014 · `apps/web/src/app/features/account/pages/sign-up/` — 77ff162 (web unit sign-up.page 9/9)
- [x] T366 Account page at `/account`: details, sign out, sign out of other devices, change password + tests — FR-009, FR-010, FR-013, FR-015 · `apps/web/src/app/features/account/pages/account/` — d4c82b7 (web unit account.page 10/10)
- [x] T367 Delete-account section on the account page, with the "forgot your password?" way + tests — FR-016, FR-017 · `apps/web/src/app/features/account/components/delete-account-form/` — 2cafdd0 (web unit delete-account-form 7/7, account.page 11/11)
- [x] T368 Privacy policy page at `/privacy`, transcribed from `privacy-policy.md`, `PRIVACY_ROUTES`; linked from sign-up, the account page, sign-in and the header menu + test — FR-023 · `apps/web/src/app/features/account/pages/privacy-policy/` — af47785 (web unit privacy-policy.page 2/2; links from sign-up, sign-in, account page, header menu covered in their specs)

### Web e2e

- [x] T370 Fixtures: stateful account mock on `context.route`, auto signed-out `test`; existing specs switched to it — plan «Web › Verification (web)» · `apps/web/e2e/fixtures/{account,test}.ts`, `apps/web/e2e/*.e2e-spec.ts` — fc537d6 (web e2e existing suites on the fixture 88/88 (chromium + mobile))
- [x] T371 e2e sign-up, sign-in, sign-out, cross-tab, limits, unavailable, slow + cancel, guard redirect — FR-001–FR-004, FR-008–FR-012, FR-022, SC-002 · `apps/web/e2e/account.e2e-spec.ts` — ec6147f (web e2e account 22/22 (11 × chromium + mobile))
- [x] T372 e2e account area: other devices, change password, delete ×2, mismatch, session expired / account deleted — FR-013, FR-015–FR-017, sync FR-017, sync FR-024 · `apps/web/e2e/account-area.e2e-spec.ts` — a1ae380 (web e2e account-area 14/14 (7 × chromium + mobile))
- [x] T373 e2e privacy policy drift guard against `privacy-policy.md`, its links — FR-023, SC-009 · `apps/web/e2e/privacy-policy.e2e-spec.ts` — 3c2dea9 (web e2e privacy-policy 6/6 (3 × chromium + mobile); drift seen failing on an edited sentence)
- [x] T374 e2e accessibility: axe on four pages, keyboard-only sign-up, 360 px — SC-008 · `apps/web/e2e/account-a11y.e2e-spec.ts` — b57800f (web e2e account-a11y 20/20 (10 × chromium + mobile))
- [x] T375 Live e2e: `playwright.live.config.ts` with the API as a second `webServer`, one journey, `test:e2e:live` in `pnpm verify` — SC-001, SC-007, FR-020 · `apps/web/playwright.live.config.ts`, `apps/web/e2e/live/account.live-spec.ts`, `apps/web/package.json` — bc95fcd (web live e2e 1/1 (API :3100 in-memory + ng serve :4301, 6.0 s journey))

### Web docs and verification

- [x] T380 Plan «Web» matches the code; `apps/web/CLAUDE.md` structure (`core/auth`, `core/store`, proxy) — this feature's docs — 99637fa (plan «Web» header, file tree and «As built (web)»; apps/web/CLAUDE.md structure and commands; HANDOFF Now, Deviations, Known issues, Done)
- [x] T381 `pnpm verify` green; initial bundle within budget with the account state eager (plan «Web › Edge cases & security») — evidence: counts and sizes — b950f5b (pnpm verify green on b950f5b: api unit 114/114, api e2e 42/42, web unit 732/732 (68 files), web e2e 150/150, live 1/1, build initial 595.35 kB raw / 151.68 kB transfer (budget 600 kB; was 649.6 kB before b950f5b))
- [x] T382 `/review` on the web diff — findings fixed or answered — 8 findings, all fixed (owner, 2026-12-04): 1 HIGH failed re-check told and logged 4e23a16; 2 HIGH every failure logged with a safe cause e9a0557; 3 MEDIUM trusted confirmation logs status and cause d868b07; 4 MEDIUM FR-005 test e2abb2e; 5 MEDIUM lazy header menu panel c1116bb (initial 597.2 → 476.8 kB raw); 6 LOW sign-out failure reason 63388d4; 7 LOW failed navigation logged c1e4a4b; 8 LOW one checked returnUrl path 40030dc — pnpm verify green after: api unit 119/119, api e2e 48/48, web unit 784/784 (70 files), web e2e 176/176, live 1/1, initial 476.82 kB raw / 126.45 kB transfer

## Docs

- [x] T330 Plan matches the code (routes, files, codes); ADRs' «Referenced by» current — plan «As built (2026-12-04)», f742a3f
- [x] T331 `HANDOFF.md`: what was built, deviations, known issues — f742a3f

## Verification

- [x] T340 `pnpm --filter api lint`, `typecheck`, `test`, `test:e2e`, `build` — all green on f1a1fa4: api unit 108/108 (12 files), api e2e 38/38 (4 files); root `prettier --check`, `eslint scripts` green; web untouched
- [x] T341 `/review` — 7 findings: transaction fc0a1b7, best-effort rehash d63af9c, limiter sweep fd8e9ee, malformed-cookie log d17c958, production env f7a9d11, docs 9daabe4; lockfile readable by pnpm (two YAML documents by pnpm 12's design, as on `main`), `pnpm audit --prod` clean
- [x] T343 Swagger covered by tests (owner, 2026-12-04: "also add Swagger to the backend"): `setupSwagger` moved from `main.ts` to `app.setup.ts`; `test/docs.e2e-spec.ts` — `/docs` serves the UI, `/docs-json` lists exactly the 8 routes, each documents a 2xx and, with a body, a 422; session routes declare the cookie and 401 — seen failing (404), then api e2e 42/42, unit 114/114, lint, typecheck, build green
- [x] T344 Security review fixes (owner, 2026-12-04, all four findings), test first, on `fix/auth-security-hardening`: `TRUST_PROXY` required in production e7ac2fd; SQLite file `0600` 3134a79; helmet 8.3.0 security headers, strict API CSP, docs-only relaxed CSP, HSTS 1 year c80c5b0; Swagger not mounted in production 78fa9e5 — each test seen failing first; api unit 119/119 (13 files), e2e 48/48 (5 files), lint, typecheck, build, root `prettier --check` green
- [x] T342 `/qa docs/specs/auth/accounts/spec.md` — after the web half exists — QA on 6f3ed62: `.qa/reports/2026-12-04-0352-auth-accounts.md` (main checkout); 3 defects fixed: Critical CONTRACT-DRIFT login CSRF through form-encoded bodies f1fcb12, c00e7e1, 35188ed (JSON-only bodies, 415 `http.unsupported-media-type`; api e2e json-only 7/7); Low BUG hint overlap at 360/400 px 6ec99c2 (web e2e 4/4); Low CONTRACT-DRIFT undocumented 400 6b415a7 (api e2e docs); SPEC-CONFLICT and 3 SPEC-GAPs wait for the owner — pnpm verify green on 35188ed: api unit 119/119, api e2e 59/59, web unit 784/784, web e2e 180/180, live 1/1
- [x] T344 QA re-test of the three fixed findings (`/qa docs/specs/auth/accounts/spec.md`), after the owner answers the SPEC-CONFLICT and the SPEC-GAPs — answered 2026-12-04 and applied: policy and FR-024 a3d4253, FR-011 020676d, sign-up with cookies blocked b1ad350, FR-020 c788eba; pnpm verify green on f05a2c2; re-test the changed FR-011, FR-020, FR-024, the policy and the cookies edge case too — re-test on 1245e0b: `.qa/reports/2026-12-04-0438-auth-accounts-retest.md` (main checkout); the three earlier findings pass; 2 new defects fixed: Medium BUG keystrokes lost after a failed submit 2784d93 (web unit form-error-summary, sign-in.page; web e2e 4/4), Low CONTRACT-DRIFT non-object JSON got 400 1368373 (api e2e json-only 6/6); 3 SPEC-GAPs wait for the owner — pnpm verify green on 1368373: api unit 119/119, api e2e 65/65, web unit 788/788, web e2e 186/186, live 1/1
- [x] T345 QA re-test — `.qa/reports/2026-12-04-1909-auth-accounts-retest-2.md` at 35db6ce: 0 BUG, 0 CONTRACT-DRIFT, 0 SPEC-GAP; every earlier finding fixed or settled by the owner

## Owner's answer on the session message across tabs (2026-12-05, sync QA re-test 2)

"«Your session ended. Sign in again.»" — from `.qa/reports/2026-12-05-1507-sync-user-data-retest-2.md` BUG 1: after a session expired or was ended from another device, the other tabs said "You were signed out in another tab." though nobody signed out. Built on `feat/sync-user-data`.

- [x] T346 The other tabs say what the tab that found the session's end says: "Your session ended. Sign in again." for an expired or ended session, "This account no longer exists." for a deleted one; "You were signed out in another tab." only after a sign-out there — FR-010 (changed 2026-12-05) · `features/account/state/account.effects.ts`, `features/account/state/account.actions.ts`, `features/account/data/account-messages.ts`, `e2e/account.e2e-spec.ts` — d5e343c (web account + sync unit 565/565; the two re-check tests, the broadcast test and the message test failed on the old effects; e2e "FR-010 (changed 2026-12-05)" 2/2 desktop + Pixel 7, red on the old effects: the other tab said "You were signed out in another tab."; account-area e2e 14/14 with the new text)

## Owner's answer on the deletion wording across tabs (2026-12-05)

"Text about the deletion, data as is" — a deletion in another tab read "You were signed out in another tab." (open point after T346). Built on `fix/account-deleted-wording`.

- [x] T347 After a deletion in another tab, every other tab says what the deleting tab says, "Your account is deleted. This device is signed out."; what happens to the device's synced data stays the deleting tab's decision (sync handles the new reason as a sign-out elsewhere, as before) — FR-010, FR-016 (changed 2026-12-05) · `features/account/state/account.effects.ts`, `features/account/state/account.reducer.ts`, `features/account/state/account.selectors.ts`, `features/sync/state/sync.effects.ts`, `e2e/account.e2e-spec.ts` — 738e8e7 (web account + sync unit 572/572; the broadcast ×2, re-check, reducer and selector tests failed on the old behaviour; e2e "FR-010, FR-016 (owner 2026-12-05 …)" 2/2 desktop + Pixel 7, red without the broadcast: the other tab never said it; the sync reconcile test shows `deleted-elsewhere` handled as `signed-out-elsewhere`)

## Owner's decision on Cyrillic text in the repository (2026-12-06)

"There must be no Ukrainian either", and for Cyrillic test data, "Replace with another script." The common-password list carried 30 Cyrillic entries. Built on `chore/repo-cleanup`.

- [x] T348 A Cyrillic entry ships as its keys on a Latin keyboard with the Russian layout, a mis-decoded one is dropped (46 832 entries); a Cyrillic password is looked up the same way, so it is still refused — FR-003 (changed 2026-12-06) · `modules/auth/passwords/latin-keys.ts`, `password-policy.ts`, `common-passwords.ts`, `scripts/build-common-passwords.mjs` — 52c2824 (api passwords unit 24/24; the size, no-Cyrillic and Cyrillic-lookup tests failed on the old list and policy)

## Open

The API half's two questions were answered by the owner on 2026-12-04: deletion
without the password stays open to any active session (as built); the
privacy policy keeps the operator-contact placeholder until a public
deployment.

The web half's six UI questions (plan «Web › Owner questions (web)») were
answered by the owner on 2026-12-04, each with option A.
