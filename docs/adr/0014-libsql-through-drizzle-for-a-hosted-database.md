---
id: ADR-0014
title: libSQL through Drizzle for a hosted database
status: Accepted
date: 2026-12-06
deciders: ['@reddnick']
---

# ADR-0014: libSQL Through Drizzle for a Hosted Database

## Context

The first public deploy puts `apps/api` on a Render free web service and
the web app on Netlify (owner, 2026-12-06: "Netlify + Render", with Turso —
`handoff/decisions.md`). Render's free instances have no persistent disk:
the filesystem is reset on every deploy, restart and spin-down, so the
SQLite file of ADR-0006 would lose every account and synced item. The data
must live outside the instance, for free, and the schema, the Drizzle
tables and the generated migrations should survive the move. Turso hosts
libSQL, a fork of SQLite that speaks the same SQL and file format, and
Drizzle 0.45 ships a `drizzle-orm/libsql` driver over `@libsql/client`
(checked in `node_modules` on 2026-12-06: `drizzle-orm@0.45.4`,
`@libsql/client@0.18.0`).

## Decision

`apps/api` reaches its database through Drizzle's libSQL driver on
`@libsql/client`: a Turso database (`libsql://…` plus an auth token) in
production, a local `file:` database in development and tests.

The SQLite dialect, the table declarations and the migrations in
`apps/api/drizzle/` stay as they are; the migrations are applied at
start-up by `drizzle-orm/libsql/migrator`. `DATABASE_URL` takes a URL
(`file:data/api.sqlite`, `file::memory:`, `libsql://…`, `https://…`,
`wss://…`); `DATABASE_AUTH_TOKEN` is required in production when the URL is
remote. `@libsql/client` is asynchronous, so every repository awaits its
queries, and a sync push runs its whole batch inside one interactive write
transaction (`BEGIN IMMEDIATE`) that commits or rolls back as one
(`sync/user-data` FR-015, `auth/accounts` FR-015). better-sqlite3 ran each
transaction synchronously, so two never overlapped inside the process; an
in-process queue keeps that guarantee — transactions run one after another
— and a local file gets a 5 s busy timeout for the statements that run
beside one. Because one queue serves every account, a call to Turso that
never answers would wedge them all, and `@libsql/client` has no timeout for
remote URLs: every transaction, and the health check's query, has a deadline
(`DATABASE_TIMEOUT_MS`, 15 s by default, under Netlify's 26 s proxy
timeout). Past it the request gets `503 database.unavailable`, the client is
replaced (a stuck call cannot be cancelled, and its stream may hold the
write lock), and the queue moves on (review of `chore/deploy`, 2026-12-06).

## Consequences

- ✅ The API keeps its data on a free host whose instances are disposable;
  local development and the test suites still need nothing but Node.
- ✅ No dialect change: tables, migrations and SQL stay SQLite's; going back
  to a plain file is a `DATABASE_URL` change.
- ✅ No native build script any more: `libsql` installs a prebuilt binary
  per platform as an optional dependency (`better-sqlite3` and its
  `allowBuilds` entry are gone).
- ⚠️ Every query is a network round trip to Turso in production. A push of
  100 changes issues several hundred statements inside one transaction —
  seconds, not milliseconds, unless Render and Turso sit in the same
  region; the write lock is held that long.
- ⚠️ Transactions run one at a time per API process (as before); a slow
  push delays the next one. Fine for a reference with a handful of devices.
- ⚠️ A transaction that passes its deadline may still commit on Turso after
  the device was told 503; the device retries the same change ids and gets
  the stored receipts (FR-015), so nothing is applied twice.
- ⚠️ An in-memory database has a single connection, which a transaction
  holds: tests that run requests side by side use a temporary file.
- 💸 A third-party host for the only persisted data: its free tier, limits
  and terms can change; backups are Turso's point-in-time restore or our
  own `turso db shell … .dump`.
- 💸 `@libsql/client` is pre-1.0 and moves fast (0.18 changed the local
  connection model to a pool); pin and re-check on upgrade.

## Alternatives considered

- **Keep the SQLite file on a Render paid disk** — rejected: a persistent
  disk needs a paid instance; the owner asked for free.
- **Neon Postgres (free tier)** — rejected: a dialect change in every table
  file, regenerated migrations and new SQL for the upserts, for the same
  "hosted, free" outcome.
- **Keep SQLite on a VM (Oracle Always Free + Docker + Caddy)** — rejected
  by the owner on 2026-12-06 ("let's go with Netlify"): a machine to run,
  patch and back up, and free ARM capacity is often unavailable.
- **Turso embedded replica (a local file synced from Turso)** — rejected:
  Render's disk is wiped on spin-down, so every cold start re-downloads the
  replica, and writes go to the remote database anyway.

## Referenced by

- [`docs/adr/0006-sqlite-through-drizzle-on-better-sqlite3.md`](0006-sqlite-through-drizzle-on-better-sqlite3.md) (the driver part, once Accepted)
- [`docs/deploy.md`](../deploy.md)
