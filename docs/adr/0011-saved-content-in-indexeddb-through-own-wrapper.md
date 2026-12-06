---
id: ADR-0011
title: Saved content in IndexedDB through our own wrapper
status: Accepted
date: 2026-12-05
deciders: ['@reddnick']
---

# ADR-0011: Saved Content in IndexedDB Through Our Own Wrapper

## Context

`platform/pwa` keeps public content on the device for offline use:

- the first batch of results of up to 20 phrases,
- thumbnails of rows that have been on screen,
- every image opened in the viewer.

All of it must fit under 50 MB, counted in bytes, with the least recently
used content removed first and images with polygons last (FR-026,
FR-028). The user's own data — history, polygons and the sync outbox —
already lives in `localStorage` through `BrowserStorage`, which has about
5 MB and must never be crowded out (FR-027). Several tabs may write at
once. No dependency for this exists in `apps/web`, and jsdom, which runs
the unit tests, has no IndexedDB. Owner, 2026-12-05: "IndexedDB, own
wrapper (Recommended)" (`HANDOFF.md` → Decisions).

## Decision

Saved content lives in one IndexedDB database, `nasa-search-offline`,
behind our own small wrapper in `core/offline/`, with `fake-indexeddb` as
a dev dependency for unit tests.

`OfflineDb` (`offline-db.ts`, about 150 lines) opens the database through
`inject(DOCUMENT).defaultView.indexedDB` and runs version upgrades. An
upgrade drops what a new shape cannot read; saved content is rebuilt, and
user data is not here (FR-017). It closes the connection on
`versionchange`, so an old tab never blocks a new version, and it wraps
requests in promises. `OfflineStore` keeps metadata (`entries`; its
`lastUsedAt` index was dropped on 2026-12-06 as never read — the budget
scan reads every row) apart from bodies (`payloads`: blobs, or JSON
validated with Zod on read). Every `put` sums the bytes and evicts in the
order of FR-028 inside one `readwrite` transaction, so concurrent tabs
cannot overshoot the limit. Any refusal (quota, private mode, no
IndexedDB) resolves to "not saved", is logged once, and is never shown to
the user (FR-027).

## Consequences

- ✅ Byte accounting, eviction order and thumbnail clean-up are atomic:
  one transaction over metadata and bodies, whichever tab writes.
- ✅ Blobs are stored as they are. A budget scan reads only metadata, at
  most about 1 100 rows.
- ✅ No runtime dependency, and IndexedDB's quota is apart from the
  `localStorage` where the user's own data lives (FR-027).
- ⚠️ The wrapper is ours to maintain: upgrade paths, `versionchange`,
  blocked opens, and transactions that auto-commit when a promise outlives
  them. That last one is the classic bug of hand-written IndexedDB code.
- ⚠️ IndexedDB is asynchronous where `BrowserStorage` is synchronous.
  Reading saved results is a promise in an effect, not a lookup in a
  reducer.
- 💸 `fake-indexeddb` is not a browser. Its transaction timing and blob
  handling differ from Safari's and Firefox's, so the PWA e2e must cover
  the real thing (T682, T684) and the browser matrix (T698).
- 💸 Object URLs made from stored blobs must be revoked on eviction and
  sign-out, or the session leaks memory (`OfflineImages`).
- 💸 The browser may still clear the whole origin, `localStorage`
  included, under storage pressure. FR-029 forbids asking for persistence,
  so that risk is accepted, not engineered away.

## Alternatives considered

- **IndexedDB through `idb`** — rejected: about 1 kB of runtime code for
  promise wrappers we need only a handful of. Its typed schema does not
  remove the transaction-lifetime pitfalls, and tests would still need
  `fake-indexeddb`.
- **Cache Storage for bodies plus a `localStorage` index** — rejected: two
  stores with no shared transaction have to be kept consistent across
  tabs. The index would also compete with history, polygons and the
  outbox for the 5 MB `localStorage` quota, against FR-027.

## Referenced by

- `docs/specs/platform/pwa/plan.md` («Decisions» Q4, «Data model ›
  Offline Store», «Core»)
- `docs/specs/platform/pwa/tasks.md` (T601, T605, T610, T611, T612)
