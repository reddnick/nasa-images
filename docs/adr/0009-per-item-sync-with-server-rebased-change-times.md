---
id: ADR-0009
title: Per-item sync with server-rebased change times
status: Accepted
date: 2026-12-04
deciders: ['@reddnick']
---

# ADR-0009: Per-Item Sync With Server-Rebased Change Times

## Context

`sync/user-data` keeps one person's query history and polygons the same on
a handful of devices that work offline for long stretches. The spec sets
rules that pull against each other: the later change to one item wins
whole and different items never overwrite each other (FR-011); a removal
beats every change made before it, even one that arrives later (FR-012,
User Story 5 scenario 3), yet a phrase used on an offline device after it
was removed elsewhere comes back (Edge Cases); "later" must not depend on
device clocks being right (FR-014, SC-004: clocks off by up to an hour);
and every change reaches the account exactly once, from any number of
tabs, across reloads (FR-015, FR-019). The order in which the server
receives changes cannot decide "later" (an offline move that arrives after
a delete would bring the polygon back), and raw device clocks cannot
either (FR-014).

## Decision

Sync is a per-item, state-based protocol: the account holds one record per
item (a phrase, an annotated image, a polygon) or its tombstone, ordered by
an **effective time** that the server derives from the device's own clock
corrected by that device's offset at the moment it sends, and devices push
an idempotent change queue and pull every record changed since a
server-assigned cursor.

- **Items and keys.** A phrase by its normalised text, a polygon by its
  generated id, an image by the library's id. A change replaces the item
  whole (`put`) or removes it (`remove`); two range removals exist —
  "history cleared" and "every polygon of an image removed" — stored as
  markers (`history_cleared_at`, `polygons_cleared_at`) so that changes
  made before them lose even when the items were unknown to the clearing
  device.
- **Effective time (FR-011, FR-014).** Each change carries `madeAt` (device
  clock when it was made); each push carries `sentAt` (device clock when
  sent). The server computes `effectiveAt = madeAt + (receivedAt − sentAt)`
  — the device's skew cancels — then raises it to at least one
  millisecond after the item's version the device had already pulled
  (`baseCursor`, capped at the account's last `seq` before the push, so a
  version the push itself writes never raises its later changes), so a
  change never sorts before what its author saw; finally it is never later
  than `receivedAt`. Where the two meet — a version made in the very
  millisecond this push arrives — the ceiling wins and the change ties
  with that version, which «Who wins» settles (_clarified 2026-12-04,
  review of the API half: chained changes of one item in one push could
  otherwise land up to 99 ms after the push arrived_). Every timestamp
  inside pushed data (`lastUsedAt`, `createdAt`, …) is rebased the same
  way, so the account speaks one clock.
- **Who wins.** For one item the higher `effectiveAt` wins whole; on a tie
  a removal wins, then the later arrival. A change older than a tombstone
  or a range marker is answered `superseded` with the winning record.
- **Order and cursor.** Every accepted change gets the account's next
  sequence number (`seq`); the record keeps it. A pull returns, in `seq`
  order, every record — live or tombstone — with `seq > cursor`. A device
  that pulled up to `seq` N has seen every version up to N.
- **Exactly once (FR-015, FR-019).** Each queued change has a random id.
  The server records a receipt per answered change id (applied or
  superseded) for 90 days and answers a repeat with the stored outcome
  without applying it again;
  beyond that a repeat is still harmless, because applying the same
  whole-item state twice yields the same item. A refused change
  (`over-quota`, FR-027) gets no receipt and is sent again later.
- **Tombstones (FR-012, FR-025).** A removal keeps the item's key, its
  `effectiveAt` and its `seq` for as long as the account exists; the data
  is dropped. Deleting the account deletes them with everything else.
- **Combining (FR-005, FR-006).** The first sign-in of a device with data
  made without an account is not a protocol message: the device pulls the
  whole account, combines it with its own copy by the source features'
  rules (counts added, the 100-phrase and 20-polygon caps by rebased
  times), and queues the result as ordinary `put`s and `remove`s — so a
  retried combine can never add the counts twice.

## Consequences

- ✅ The spec's conflict rules are one comparison per item, tested
  without a network; a skewed clock moves nothing, because skew appears in
  both `madeAt` and `sentAt`.
- ✅ Changes commute: a batch may be retried, reordered or split across
  tabs, and the account ends in the same state — which makes the
  multi-tab outbox and the retry loop simple.
- ✅ The server validates each item with the source features' own schemas
  and limits (FR-026), counts annotated images in SQL for the quota
  (FR-027), and erases everything with the account's row (FR-023).
- ⚠️ "Later" is the device's clock between the change and the send: a
  user who corrects their clock while offline shifts those changes by the
  correction. Network latency adds an error of up to one round trip.
- ⚠️ Last change wins whole: uses of one phrase counted on two offline
  devices are not added (accepted by the spec's Edge Cases).
- 💸 Tombstones are never pruned: every phrase and polygon ever removed
  leaves a row of about 100 bytes until the account is deleted. Pruning
  would let a device back from a long absence resurrect removed items.
- 💸 A receipts table and an hourly sweep exist only to make repeats
  exact; the web app needs a change tracker, a persisted outbox, a cursor
  and a leader tab — a second persistence layer beside the tier 1
  storage.
- 💸 The account's timestamps are the server's: a device's own
  `lastUsedAt` values shift by its skew after the first sync.

## Alternatives considered

- **Whole-document last-writer-wins** (each device uploads its whole
  history and annotations) — rejected: different items overwrite each
  other (FR-011) and a stale device erases removals (FR-012).
- **A CRDT library (Automerge, Yjs)** — rejected: opaque binary documents
  the server cannot validate (FR-026) or count for the quota (FR-027), a
  merge order fixed by the library rather than "the later change", and
  60 kB to 1 MB (WASM) more in the bundle for two small collections.
- **Server arrival order** — rejected: a polygon moved offline before it
  was deleted elsewhere comes back when the move arrives (User Story 5,
  scenario 3).
- **Device timestamps as-is, or hybrid logical clocks** — rejected: both
  rank by the device's physical clock, so a device an hour fast wins every
  conflict for an hour (FR-014, SC-004).
- **Version vectors with "removal wins concurrent changes"** — rejected:
  they tell concurrency apart but not which concurrent change was later,
  so the phrase used offline after its removal could never come back.
- **Pruning tombstones after N days and resetting devices away longer** —
  rejected: the device's queued offline work older than N days would be
  dropped or would resurrect removed items (FR-012, FR-015).

## Referenced by

- [`docs/specs/sync/user-data/plan.md`](../specs/sync/user-data/plan.md)
- [`docs/specs/sync/user-data/spec.md`](../specs/sync/user-data/spec.md) (Related)
