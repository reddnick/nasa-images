---
id: ADR-0007
title: Opaque session cookie over JWT
status: Accepted
date: 2026-12-03
deciders: ['@reddnick']
---

# ADR-0007: Opaque Session Cookie Over JWT

## Context

`auth/accounts` needs sessions that survive reloads and browser restarts
(FR-008), end **at once** on sign-out, "sign out of all other devices", a
password change and account deletion (FR-010, FR-013, FR-015, FR-016,
SC-005), expire after 14 days unused or 90 days after sign-in (FR-008), are
"usable only by the browser profile they were issued to and not readable by
scripts running in the page" (FR-020), and tell "session expired" apart
from "account no longer exists" (FR-022, `sync/user-data` FR-024). The web
app runs on its own origin (`http://localhost:4200` in dev) and calls the
API on another (`http://localhost:3000`); both are the same site.

## Decision

A session is a random 256-bit token held by the browser in an `HttpOnly`,
`Secure`, `SameSite=Strict` cookie and stored server-side only as its
SHA-256 hash, in a `sessions` row with its account, creation, last-use and
expiry times.

The cookie value is `<accountId>.<token>`. The server hashes the token,
finds the row, checks both expiries and the account, and slides the idle
expiry on use (written at most once a minute). A cookie whose row is gone
is refused as `auth.session-expired` when its account still exists and as
`auth.account-deleted` when it does not — so deletion needs no tombstone
and nothing about a deleted account is kept. Ending sessions is a `DELETE`
of rows: one row on sign-out, all but the current one on "sign out of all
other devices" and a password change, all of them by cascade on deletion.
The cookie is named `__Host-session` (no `Domain`, `Path=/`), lives at most
90 days (`Max-Age`), and is sent cross-origin only to the allow-listed web
origin (`credentials: true` CORS).

## Consequences

- ✅ Revocation is immediate and exact — a deleted row is a refused
  session on the very next request, on every device.
- ✅ Scripts in the page never see the token (FR-020); a database leak
  yields hashes that cannot be replayed.
- ✅ `SameSite=Strict` plus a CORS allow-list keeps other sites from
  riding the session (CSRF) without a separate CSRF token.
- ⚠️ Every authenticated request reads one row by primary key, and at
  most once a minute writes its last-use time — trivial for SQLite, but a
  lookup JWT would not need.
- ⚠️ The web app must call the API with credentials
  (`withCredentials: true`), and the web origin must be listed in
  `CORS_ORIGINS`; a wrong origin fails as a CORS error, not as a 401.
- 💸 `Secure` cookies need HTTPS when deployed; browsers accept them on
  `http://localhost` only. Safari's handling of `Secure` on localhost has
  varied, hence `SESSION_COOKIE_SECURE=false` for local runs only, which
  also drops the `__Host-` prefix (`session`).
- 💸 The cookie carries the account's id (a random UUID, no personal data)
  so that "account no longer exists" can be told apart without storing
  anything about deleted accounts.

## Alternatives considered

- **JWT (signed, stateless)** — rejected: it cannot be revoked before it
  expires, so FR-010, FR-013, FR-015 and SC-005 would need a server-side
  denylist or per-account version check — state on every request anyway,
  plus a signing key to manage and rotate.
- **Token in `localStorage` sent as a bearer header** — rejected: any
  script in the page can read it, which FR-020 forbids.
- **`express-session` / Passport with a SQLite store** — rejected: two
  dependencies and a store adapter for what is one table and a guard, and
  their sessions hold data we do not want to keep (FR-021).

## Referenced by

- [`docs/specs/auth/accounts/plan.md`](../specs/auth/accounts/plan.md)
- [`docs/specs/auth/accounts/spec.md`](../specs/auth/accounts/spec.md) (Related)
- [`docs/specs/sync/user-data/plan.md`](../specs/sync/user-data/plan.md)
- [`docs/specs/sync/user-data/spec.md`](../specs/sync/user-data/spec.md) (Related)
