---
spec: ./spec.md
plan: ./plan.md
status: In progress
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-04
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
shared API foundation; the web half is planned and listed separately
before it starts (plan «Web»). Branch: `feat/auth-accounts`.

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

Planned separately before it starts (plan «Web»): forms, account area,
privacy-policy page, signed-in indicator, cross-tab sign-out — FR-006,
FR-009, FR-014, FR-023, SC-001, SC-008.

## Docs

- [x] T330 Plan matches the code (routes, files, codes); ADRs' «Referenced by» current — plan «As built (2026-12-04)», this commit
- [x] T331 `HANDOFF.md`: what was built, deviations, known issues — this commit

## Verification

- [x] T340 `pnpm --filter api lint`, `typecheck`, `test`, `test:e2e`, `build` — all green on f1a1fa4: api unit 108/108 (12 files), api e2e 38/38 (4 files); root `prettier --check`, `eslint scripts` green; web untouched
- [x] T341 `/review` — 7 findings: transaction fc0a1b7, best-effort rehash d63af9c, limiter sweep fd8e9ee, malformed-cookie log d17c958, production env f7a9d11, docs this commit; lockfile readable by pnpm (two YAML documents by pnpm 12's design, as on `main`), `pnpm audit --prod` clean
- [x] T343 Swagger covered by tests (owner, 2026-12-04: "also add Swagger to the backend"): `setupSwagger` moved from `main.ts` to `app.setup.ts`; `test/docs.e2e-spec.ts` — `/docs` serves the UI, `/docs-json` lists exactly the 8 routes, each documents a 2xx and, with a body, a 422; session routes declare the cookie and 401 — seen failing (404), then api e2e 42/42, unit 114/114, lint, typecheck, build green
- [ ] T342 `/qa docs/specs/auth/accounts/spec.md` — after the web half exists

## Open

None. Both questions were answered by the owner on 2026-12-04: deletion
without the password stays open to any active session (as built); the
privacy policy keeps the operator-contact placeholder until a public
deployment.
