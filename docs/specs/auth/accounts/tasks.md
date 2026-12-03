---
spec: ./spec.md
plan: ./plan.md
status: Open
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-03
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

- [ ] T300 Dependencies (`drizzle-orm`, `better-sqlite3`, `drizzle-kit`), `allowBuilds`, env schema + typed config + `.env.example` — plan «Configuration» · `apps/api/package.json`, `pnpm-workspace.yaml`, `apps/api/src/config/`
- [ ] T301 `AppException`, common error codes, `GlobalExceptionFilter` + tests, `ResponseInterceptor`, `Clock`, `app.setup.ts`, `main.ts` with Swagger; sample controller removed — plan «Shared API foundation» · `apps/api/src/common/`, `apps/api/src/app.setup.ts`
- [ ] T302 Database module (`better-sqlite3`, pragmas, migrations at start-up), `drizzle.config.ts`, health module, e2e test support + `health`/`foundation` e2e — plan «Shared API foundation» · `apps/api/src/database/`, `apps/api/src/modules/health/`, `apps/api/test/`

## Auth building blocks

- [ ] T310 Constants, error codes, request schemas + tests — FR-002, FR-003, FR-017 · `apps/api/src/modules/auth/auth.{constants,errors,schemas}.ts`
- [ ] T311 `PasswordHasher` (scrypt, self-describing string, `needsRehash`) + tests — FR-018 · ADR-0008 · `apps/api/src/modules/auth/passwords/password-hasher.ts`
- [ ] T312 Common-password list, `PasswordPolicy` + tests, regeneration script — FR-003 · `apps/api/src/modules/auth/passwords/`, `scripts/build-common-passwords.mjs`
- [ ] T313 `AttemptLimiter` + tests (pause, per-source windows, in-flight, sweep, SC-006 bound) — FR-011, FR-019, FR-024, SC-006 · `apps/api/src/modules/auth/limits/attempt-limiter.ts`
- [ ] T314 Tables, first migration, entities, repositories — plan «Data model», FR-021 · `apps/api/src/modules/auth/auth.tables.ts`, `*.entity.ts`, `*.repository.ts`, `apps/api/drizzle/`
- [ ] T315 Session cookie: token, value format, parsing, options + tests — FR-020 · ADR-0007 · `apps/api/src/modules/auth/session-cookie.ts`

## Services

- [ ] T316 `CredentialCheck` (gated password check, dummy hash) + tests — FR-011, FR-012 · `apps/api/src/modules/auth/credential-check.ts`
- [ ] T317 `SessionService` (sign-in, authenticate, sign-out, sign-out-others, sweep) + tests — FR-007, FR-008, FR-010, FR-012, FR-013 · `apps/api/src/modules/auth/session.service.ts`
- [ ] T318 `AccountService` (sign-up, me, change password, delete with password or email) + tests — FR-001–FR-004, FR-015–FR-017, FR-019 · `apps/api/src/modules/auth/account.service.ts`

## HTTP

- [ ] T319 `SessionGuard`, `@CurrentSession()`, controllers, `AccountView`, `AuthModule`, Swagger, `index.ts` — plan «API contract» · `apps/api/src/modules/auth/`
- [ ] T320 e2e accounts: sign-up, me, change password, delete ×2 — FR-001–FR-004, FR-015–FR-019, SC-003, SC-007 · `apps/api/test/accounts.e2e-spec.ts`
- [ ] T321 e2e sessions: sign-in, limits, sign-out, sign-out-others, expiry, cookie flags — FR-007, FR-008, FR-010–FR-013, FR-020, SC-004, SC-005 · `apps/api/test/sessions.e2e-spec.ts`

## Web

Planned separately before it starts (plan «Web»): forms, account area,
privacy-policy page, signed-in indicator, cross-tab sign-out — FR-006,
FR-009, FR-014, FR-023, SC-001, SC-008.

## Docs

- [ ] T330 Plan matches the code (routes, files, codes); ADRs' «Referenced by» current
- [ ] T331 `HANDOFF.md`: what was built, deviations, known issues

## Verification

- [ ] T340 `pnpm --filter api lint`, `typecheck`, `test`, `test:e2e`, `build` — api unit N/N, api e2e N/N
- [ ] T341 `/review` — findings fixed or answered
- [ ] T342 `/qa docs/specs/auth/accounts/spec.md` — after the web half exists

## Open

1. Who may delete without the password (plan «Open questions» 1) — the
   owner; not blocking, the approved spec is implemented.
2. Operator contact in the privacy policy — the owner, before deploying.
