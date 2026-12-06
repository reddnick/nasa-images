---
spec: ./spec.md
tasks: ./tasks.md
status: Implemented
owner: '@reddnick'
created: 2026-12-04
updated: 2026-12-05
related-adrs: [ADR-0002, ADR-0006, ADR-0007, ADR-0009]
---

# Plan: User Data Sync

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Summary

The protocol is [ADR-0009](../../../adr/0009-per-item-sync-with-server-rebased-change-times.md):
one record per item (phrase, annotated image, polygon) or its tombstone,
ordered by an effective time the server derives from the device's clock
corrected by the device's offset; devices push an idempotent change queue
and pull every record changed since a cursor. **API** — a new `sync`
module in `apps/api` with two routes on one collection, `POST` and `GET
/api/v1/sync/changes`, behind `SessionGuard` (FR-003, FR-004, FR-008,
FR-009, FR-011, FR-012, FR-014, FR-015, FR-019, FR-023, FR-025–FR-027),
storing per-kind tables in the SQLite file of
[ADR-0006](../../../adr/0006-sqlite-through-drizzle-on-better-sqlite3.md),
every row cascading from `accounts.id` (FR-023). **Web** — a new
`features/sync` domain (NgRx, ADR-0002) that tracks changes of the two
tier 1 stores by diffing their state, keeps a persisted outbox, pushes,
pulls and applies remote records through new actions of those stores
once no gesture or suggestion panel is open (FR-005–FR-010, FR-013,
FR-015–FR-022, FR-024, FR-027). First sign-in combining (FR-005–FR-007)
is done on the device by pure functions and queued as ordinary changes,
so a retried combine never adds counts twice. Sync reacts to the
session through the root `account` state of the auth web half
(`docs/specs/auth/accounts/plan.md` § Web) and never imports its
internals. To run on every page — sign-out may happen on `/account` — the
two tier 1 stores and sync move to a lazily loaded parent route that wraps
all pages (see «Web → Registration»). The owner answered both open
questions on 2026-12-04 («Open questions»): a `packages/contracts`
package, and the 20 most recently changed polygons with a message.

## Data model

### API tables (`modules/sync/sync.tables.ts`, migration `0001_sync`)

Times are integer milliseconds on the **server's** clock (ADR-0009: every
timestamp of pushed data is rebased). Every table's `account_id` is a
foreign key to `accounts.id` with `ON DELETE CASCADE` (FR-023, SC-009);
nothing else ever deletes item rows (FR-025).

#### `sync_accounts` — one per account, created on its first sync request

| Column                | Type      | Constraints                                     | FR             |
| --------------------- | --------- | ----------------------------------------------- | -------------- |
| `account_id`          | `text`    | PK, FK → `accounts.id` cascade                  | FR-004, FR-023 |
| `last_seq`            | `integer` | not null, default 0; the account's change order | FR-009, FR-014 |
| `history_cleared_at`  | `integer` | null; effective time of the latest clear        | FR-012         |
| `history_cleared_seq` | `integer` | null; `seq` of that clear (for `baseCursor`)    | FR-014         |

#### Columns every item table has

| Column         | Type      | Constraints                                                     | FR             |
| -------------- | --------- | --------------------------------------------------------------- | -------------- |
| `account_id`   | `text`    | FK → `accounts.id` cascade; part of the PK                      | FR-004         |
| `seq`          | `integer` | not null; `sync_accounts.last_seq + 1` when this version landed | FR-009         |
| `effective_at` | `integer` | not null; the version's effective time (ADR-0009)               | FR-011, FR-014 |
| `change_id`    | `text`    | not null; the change that produced this version                 | FR-015         |
| `removed`      | `integer` | 0/1; 1 = tombstone, data columns null                           | FR-012         |

Index `(account_id, seq)` on each table serves the pull. Data columns
typed `z.number()` by the tier 1 shapes (times, counts, frame, rotation)
are `real`; `z.int()` ones (`color_index`, `order`) and the sync columns
are `integer`. `sync.tables.ts` imports `accounts` from
`auth/auth.tables.ts`, not the auth `index.ts`: drizzle-kit loads table
files on their own under CommonJS, and the index drags in the Nest graph.

#### `sync_phrases` — PK `(account_id, phrase)`

`phrase` (normalised, 2–100 chars), `first_used_at`, `last_used_at`,
`use_count` (≥ 1), `open_count` (≥ 0), `last_match_count` (≥ 0) — the
`rememberedQueryDtoSchema` fields of `search/query-history` (FR-003,
FR-006).

#### `sync_images` — PK `(account_id, image_id)`; never tombstoned

| Column                 | Type      | Constraints                                              | FR     |
| ---------------------- | --------- | -------------------------------------------------------- | ------ |
| `image_id`             | `text`    | the library's `nasa_id`, ≥ 1 char, no maximum (T401)     | FR-003 |
| `frame_width/height`   | `real`    | ≥ 1; null only on a placeholder (below)                  | FR-003 |
| `title`                | `text`    | null; 1–500 chars; named in the FR-007 message           | FR-007 |
| `live_polygons`        | `integer` | not null, default 0; maintained in the same transaction  | FR-027 |
| `polygons_cleared_at`  | `integer` | null; effective time of the latest "remove all polygons" | FR-012 |
| `polygons_cleared_seq` | `integer` | null                                                     | FR-014 |

Index `(account_id, live_polygons)`: the quota is `count(*) where
live_polygons > 0` (FR-027).

**Placeholder** (T402): an `image.clear` for an image the account has not
seen yet — its device's `polygon.put`s for it may arrive later, from
another batch or tab — still needs its marker, or those older puts would
bring the polygons back (FR-012). It lands in a row with a null frame,
`seq` 0 and `effective_at` 0: never pulled (`seq > since` excludes it),
never a record; the first `image.put` or `polygon.put` of the image fills
it and gives it a `seq`.

#### `sync_polygons` — PK `(account_id, polygon_id)`

`image_id` (not null, never changes; index `(account_id, image_id,
removed)`), `vertices` (`text`, JSON of 3–50 `{ x, y }`), `rotation`
(`real`), `color_index`, `order` (`integer` ≥ 0), `created_at`,
`changed_at` (= `effective_at` of the last `put`, the "most recently
changed" key of FR-006). The `persistedPolygonSchema` fields of
`annotations/polygon-editor` plus `changedAt`.

#### `sync_receipts` — PK `(account_id, change_id)`

`outcome` (`applied` \| `superseded`), `kind`, `key` (both null for the
range clears, which answer without a record — see push), `applied_at`;
index `applied_at`. A repeated change id is answered from here (FR-015, FR-019).
An hourly sweep deletes receipts older than 90 days (ADR-0009); an
`over-quota` answer writes no receipt.

### Constants (`modules/sync/sync.constants.ts`) — product rules

| Constant                     | Value                        | FR                       |
| ---------------------------- | ---------------------------- | ------------------------ |
| `SYNC_DATA_VERSION`          | `1` (contracts, re-exported) | FR-026                   |
| `SYNC_OLDEST_DATA_VERSION`   | `1`                          | FR-026 (client-outdated) |
| `MAX_PHRASES`                | `100`                        | FR-006 (history FR-004)  |
| `MAX_POLYGONS_PER_IMAGE`     | `20`                         | FR-006 (editor FR-011)   |
| `MIN_VERTICES` / `MAX_…`     | `3` / `50`                   | FR-026                   |
| `MAX_ANNOTATED_IMAGES`       | `500`                        | FR-027                   |
| `PUSH_MAX_CHANGES`           | `100`                        | —                        |
| `PULL_DEFAULT_LIMIT` / `MAX` | `500` / `1000`               | —                        |
| `RECEIPT_TTL_MS`             | 90 days                      | FR-015                   |
| `RECEIPT_SWEEP_INTERVAL_MS`  | 1 hour                       | FR-015                   |
| `MAX_CLOCK_AHEAD_MS`         | 1 day (contracts)            | FR-026 (T503, T504)      |

The wire limits — `MIN_POLYGON_VERTICES` / `MAX_POLYGON_VERTICES`,
`MAX_IMAGE_TITLE_LENGTH`, `PUSH_MAX_CHANGES`, `PULL_DEFAULT_LIMIT` /
`PULL_MAX_LIMIT` — are defined once in `packages/contracts/src/limits.ts`
(the schemas enforce them) and re-exported here, not redefined (T400).
`apps/api` depends on the package (`"@nasa-search/contracts":
"workspace:*"`), and `dev:api` builds it first like `dev:web` (T401).

Entity ids — `image_id`, `polygon_id` — have **no maximum length** (T401):
the tier 1 persisted shapes set none, so a limit only on the wire would make
a device's own valid data fail its whole push (and a limit in the shared
shapes would drop saved data on load, against FR-026). The 512 kB body
limit bounds them.

### Device storage (web, `localStorage` through `BrowserStorage`)

| Key                                   | Holds                                                                                                                                                                              | Written by                                                                         | FR                             |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------ |
| `nasa-search.history.v1`              | unchanged tier 1 shape — the device copy, anonymous or the owner's                                                                                                                 | history `persist`                                                                  | FR-003                         |
| `nasa-search.annotations.v1`          | tier 1 shape + optional `title` (image) and `changedAt` (polygon), see below                                                                                                       | annotations                                                                        | FR-003, FR-006                 |
| `nasa-search.sync.v1`                 | `SyncMeta`: `{ version: 1, owner: accountId \| null, cursor, phase: 'ready' \| 'combining', staged?, status, lastSuccessAt, quotaNoticeShown, hidden? }`                           | sync                                                                               | FR-007, FR-017, FR-018, FR-020 |
| `nasa-search.sync.v1.outbox.<id>`     | one `OutboxEntry` per queued change: `{ accountId, itemKey, held: boolean, change: WireChange }`                                                                                   | the tab that made it                                                               | FR-015, FR-019                 |
| `nasa-search.sync.v1.combined-notice` | `CombineSummary` — what a finished combine added, until a page in front says it                                                                                                    | `finishCombine` writes, the page that says it removes                              | FR-007                         |
| `nasa-search.sync.v1.notice.<id>`     | one `SyncNotice` per thing a push did that the user is told — `{ id, at, kind: 'refused', count }` or `{ id, at, kind: 'trimmed', titles }` — until a page in front says it (T508) | the leader's `notify` writes, the page that says it removes; removed with the meta | FR-015, FR-020                 |

Everything read back is validated (`syncMetaSchema`, `outboxEntrySchema`
in `features/sync/data/sync.schemas.ts`): an unreadable outbox entry is
removed and the count logged; an unreadable meta reads as absent and is
left in place. `BrowserStorage.keys(prefix)` lists the outbox keys, saved
or held in memory. A `stage()` the browser refuses (quota) changes
nothing — it is a `trySet`, so not even memory holds it (T463) — and
reports `false`; without any browser storage the combine runs in memory
like the rest of the app.

One key per outbox entry keeps every write a single synchronous
`setItem` that no other tab overwrites (FR-019); changes commute
(ADR-0009), so their order in storage does not matter. `staged` holds a
combine in progress: the combined snapshot and its changes, written in
one `setItem` before anything else, so a reload half-way repeats the
copy, never the summing (FR-005). `status` and `lastSuccessAt` are
written by the leader tab so that every tab shows the same state
(FR-019, FR-020). `hidden` (FR-017, changed 2026-12-04) holds an account's
copy while its session has ended: `{ owner, cursor, lastSuccessAt,
quotaNoticeShown, history, annotations }`, the two tier 1 documents
verbatim, moved there in one `trySet` (a write that lands whole or changes
nothing, `BrowserStorage.trySet`) before the tier 1 keys are removed; the
meta then has `owner: null`, because what the device shows has no account.

### Tier 1 model additions (both invisible without an account, FR-001)

| Where                                     | Change                                                                                                                                                                 | FR             |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `Polygon.changedAt` (`number`)            | set to `createdAt` on add, to the action's `at` on move and rotate; persisted optional, read as `createdAt` when absent                                                | FR-006, FR-026 |
| `AnnotatedImage.title?` (`string`)        | from the search result at `viewerOpened`, and at `frameMeasured` for an image first known there (1–500 chars, trimmed, cut; `data/image-title.ts`); persisted optional | FR-007         |
| `annotationsActions.polygonMoved/Rotated` | gain `at` (epoch ms), like the history actions already carry                                                                                                           | FR-006         |
| `selectPolygonsForImage`                  | ties of `order` broken by `createdAt`, then `id` — two devices may give two new polygons the same `order`                                                              | FR-011         |

Old saved data without the new fields loads and is upgraded on the next
save (FR-026: older data is upgraded, never dropped); the persisted
`version` stays `1` because both fields are optional.

## API contract

Base: `/api/v1`. Envelope: `{ data }` / `{ error: { code, message,
details? } }`. **Auth: session** — the `__Host-session` cookie checked by
`SessionGuard`; the account is always the session's, never a field of the
body (FR-004, SC-007). `Cache-Control: no-store` as on every route.

### Wire schemas (`packages/contracts` — «Open questions» 1, resolved)

The item shapes are the tier 1 persisted shapes, not copies of them:

| Schema                | Built from                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `phraseRecordSchema`  | `rememberedQueryDtoSchema` (`search/query-history`), phrase also normalised: no leading/trailing or double spaces, lower-case |
| `imageRecordSchema`   | `persistedImageSchema` + `title?` 1–500                                                                                       |
| `polygonRecordSchema` | `persistedPolygonSchema` (3–50 vertices, finite numbers) + `changedAt`                                                        |
| `changeSchema`        | discriminated on `op`; every change has `id` (UUID), `madeAt` (epoch ms, device clock), `baseCursor` (int ≥ 0)                |

| `op`             | Payload                                                    | Meaning                                                                                   |
| ---------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `phrase.put`     | `phrase: phraseRecordSchema`                               | remembered, used, opened, match count lost                                                |
| `phrase.remove`  | `phrase: string`                                           | removed, replaced (FR-003 of history), evicted by the cap                                 |
| `history.clear`  | —                                                          | the whole history cleared                                                                 |
| `image.put`      | `image: imageRecordSchema`                                 | frame or title of an annotated image                                                      |
| `polygon.put`    | `polygon: polygonRecordSchema`, `image: imageRecordSchema` | closed, moved, rotated, rescaled; carries its image so the order of changes never matters |
| `polygon.remove` | `polygonId`, `imageId`                                     | deleted                                                                                   |
| `image.clear`    | `imageId`                                                  | every polygon of the image removed                                                        |

`pushChangesSchema` = `{ dataVersion: int ≥ 1, sentAt: epoch ms, changes:
changeSchema[1..100] }`, change ids unique within the body;
`pullQuerySchema` = `{ since: int ≥ 0, limit?: 1..1000 (default 500),
dataVersion: int ≥ 1 }`, read from the query string: digits only, turned
into numbers by the schema. All objects strict — unknown fields are a `422`
(FR-026); the answers' `data` is strict too (`pushResultSchema`,
`pullResultSchema`, with `changeResultSchema` and `syncQuotaSchema`), so a
device never strips a field it cannot read and writes the item back
without it. A `polygon.put` whose `image.id` is not its polygon's `imageId`
fails the schema (`422 validation.failed`, path `image.id`); the stored
polygon's image is checked by the service (`sync.polygon-image-changed`).
Package: `@nasa-search/contracts`, built by `tsc` to `dist/` (ESM +
declarations, `"sideEffects": false`) so the API runs it under Node and
the web build tree-shakes it.

`SyncRecord` (what a pull returns, and what a push answers with) —
discriminated on `kind`: `{ seq, kind: 'phrase', key, removed: false,
phrase }` \| `{ seq, kind: 'phrase', key, removed: true }` \| `{ seq, kind:
'image', key, image }` \| `{ seq, kind: 'polygon', key, removed: false,
polygon }` \| `{ seq, kind: 'polygon', key, removed: true, imageId }`.

**Bounds by the tier 1 rules (T481, owner 2026-12-04 on the QA SPEC-GAP).**
The wire records add the bounds the tier 1 rules already keep; the tier 1
storage shapes are unchanged, so nothing a device saved is dropped on load.
A change outside them is a `422 validation.failed` naming each field; a
record outside them in a pull page is skipped by the device (T494).

| Field                                      | Bound                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useCount` / `openCount`, `lastMatchCount` | whole numbers, ≥ 1 / ≥ 0                                                                                                                                                                                                                                                                                                                                                                         |
| `firstUsedAt`, `lastUsedAt`                | `firstUsedAt ≤ lastUsedAt` (path `firstUsedAt`); the device sends `min(first, last)` (`toPhraseRecord`), since a first use pulled from a device whose clock ran ahead may be later than a use here                                                                                                                                                                                               |
| `rotation`                                 | finite, in (−π, π], with 1e-9 above π allowed — `normaliseAngle` can land a hair above π                                                                                                                                                                                                                                                                                                         |
| `colorIndex`                               | whole number, 0 ≤ i < `POLYGON_PALETTE_SIZE` (6, `limits.ts`; the web palette is checked against it)                                                                                                                                                                                                                                                                                             |
| ids (`id`, `imageId`, `key`, `polygonId`)  | 1–200 characters (`MAX_ENTITY_ID_LENGTH`, `wireIdSchema`) — replaces T401's "no maximum"                                                                                                                                                                                                                                                                                                         |
| `frameWidth`, `frameHeight`                | whole numbers ≥ 1                                                                                                                                                                                                                                                                                                                                                                                |
| `vertices`                                 | finite, within the frame grown by its diagonal on each side (x ∈ [−d, w + d], y ∈ [−d, h + d], d = √(w² + h²)): vertices are stored unrotated around a centre the editor keeps in the frame, and no vertex of an in-frame polygon is further than d from it, so every rotation fits. Checked with the image a `polygon.put` carries, and on a pull page against an image record on the same page |

**Times (T503, owner 2026-12-05 on the QA re-test SPEC-GAP: "Bound the times
and clarify the text"; the limit changed by T504, owner 2026-12-05 on QA re-test 2
BUG 2 and SPEC-CONFLICT FR-014 / FR-026: "Limit after rebasing + queue").**
Every synced time — `firstUsedAt`, `lastUsedAt`, `createdAt`, `changedAt`,
`madeAt`, `sentAt`, and `serverTime` in answers — is a whole number of
milliseconds ≥ 0 (`epochMsSchema`), and a polygon's `createdAt ≤ changedAt`
(path `createdAt`). Those are the only rules on the raw device times. The
one-day limit (`MAX_CLOCK_AHEAD_MS`, `limits.ts`) is on a change's time
**after** the server rebases it onto its own clock (ADR-0009): `madeAt +
(receivedAt − sentAt)` may be at most `receivedAt + MAX_CLOCK_AHEAD_MS`, which
is `madeAt − sentAt ≤ MAX_CLOCK_AHEAD_MS` — a change made more than a day after
its push was sent on the same device clock, i.e. a clock set back by more than
a day between making and sending it. `timesAhead` (`packages/contracts`,
called by `SyncService.push` before the push counts against the rate limit)
names each such `changes.<i>.madeAt`, answered `422 validation.failed`; the
device then drops those changes (§ Effects, T505). What each time gets:

- **`sentAt`** — shape only. It is the measure of the device's offset, so
  rebased it is `receivedAt` by definition: any device clock, however far
  off, syncs (FR-014).
- **`madeAt`** — shape, plus the rebased limit above. Within it, the
  effective time is capped at `receivedAt` as before.
- **The item's own times** (`firstUsedAt`, `lastUsedAt`, `createdAt`) —
  shape only, then rebased and kept within `[0, receivedAt]` (`rebase`).
  They are not refused for their lead: they may be the account's own
  times, pulled or combined into the device copy, which the device's
  offset cannot place — a device three days slow re-sending a phrase whose
  `lastUsedAt` it pulled would otherwise be refused. `changedAt` is
  replaced by the effective time.

Before T504 the limit was on the raw times, against the server's clock, so a
device more than a day fast could not push at all (QA re-test 2 BUG 2). What
each side does so its own data always passes:

- **Device.** `toPolygonRecord` sends `createdAt` no later than `changedAt`
  — a polygon pulled from a device whose clock ran ahead, then moved here,
  was "changed before it was created" on this clock (the convergence suite
  found it, with five-hour skews); `toPhraseRecord` already does the same
  for `firstUsedAt`. Tier 1 times come from `Date.now()`, so they are whole
  and ≥ 0; the tier 1 storage shapes stay unchanged.
- **Server.** `rebase` never returns below 0 (a device running ahead may
  hold a time older than its lead), and a stored polygon's `createdAt` is
  at most its effective `changedAt` (a change made, on its device's clock,
  before the polygon it carries was created). Every record the server
  writes reads back on every device.
- **Records stored before T503** with a time outside these rules (QA
  stored `firstUsedAt: -5` as `-4`, and `createdAt` after `changedAt`) are
  skipped and noted by a device's pull (T494) and stay in the account.

### Error codes (`SyncErrorCode` in `sync.errors.ts`, plus the shared ones)

| Status | Code                         | When                                                                                                                                                                                | FR             |
| ------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 401    | `auth.not-signed-in`         | no (well-formed) session cookie                                                                                                                                                     | FR-004, FR-017 |
| 401    | `auth.session-expired`       | the session ended or expired; the account exists — the device keeps its data                                                                                                        | FR-017         |
| 401    | `auth.account-deleted`       | the account no longer exists — the device discards its outbox and its copy                                                                                                          | FR-024         |
| 422    | `validation.failed`          | body or query fails its schema (shapes, limits, duplicate ids); `details: [{ path, message }]`                                                                                      | FR-026         |
| 422    | `sync.polygon-image-changed` | a `polygon.put` names a different image than the account's polygon with that id                                                                                                     | FR-026         |
| 409    | `sync.client-outdated`       | `dataVersion` is older than the server can answer in; `details: { serverVersion }` → reload                                                                                         | FR-026         |
| 409    | `sync.server-outdated`       | `dataVersion` is newer than the server's (a rollout in progress) → retry later                                                                                                      | FR-026         |
| 409    | `sync.cursor-ahead`          | `since` > the account's `last_seq` (data restored from a backup) → full pull from 0                                                                                                 | FR-009         |
| 413    | `http.payload-too-large`     | body over 512 kB (a full batch of 100 polygons × 50 vertices is about 250 kB)                                                                                                       | —              |
| 429    | `sync.too-many-pushes`       | more than `SYNC_PUSHES_PER_MINUTE` (60) pushes of the account in a sliding minute; `Retry-After` and `details: { retryAfterSeconds }` (security review of the API half, 2026-12-04) | —              |
| 500    | `internal.error`             | anything unexpected; logged, never described                                                                                                                                        | —              |

The quota is **not** an HTTP error: one change over the quota must not
block the others in its batch, so it is a per-change outcome (FR-027).

### `POST /sync/changes` — push — FR-008, FR-011, FR-012, FR-014, FR-015, FR-019, FR-026, FR-027

**Request:** `pushChangesSchema`. The whole batch runs in one SQLite
transaction (one write transaction on libSQL, each step awaited before the
next — changed 2026-12-06, ADR-0014), change by change in array order:

1. **Receipt** — `(account, change id)` known → the stored outcome and the
   item's current record; nothing is applied again (FR-015, FR-019).
2. **Effective time** — `effectiveAt = madeAt + (receivedAt − sentAt)`,
   at least `effective_at + 1` of the current item version — or range
   marker — whose `seq ≤ min(baseCursor, the account's last seq before
the push)`, and finally at most `receivedAt`: where floor and ceiling
   meet, the ceiling wins and the tie rule decides (ADR-0009, clarified
   2026-12-04 — chained changes of one item in one push could land up to
   99 ms after the arrival).
   Every timestamp inside the payload is rebased by the same offset and
   capped at `receivedAt`; `polygon.changedAt` becomes `effectiveAt`.
3. **Decide** (`conflict.ts`, pure) — `superseded` when the current
   version is newer (on a tie the tombstone wins, otherwise the arrival),
   or when a range marker (`history_cleared_at`, the image's
   `polygons_cleared_at`) is at or after `effectiveAt`; else apply:
   - `phrase.put`/`phrase.remove`, `polygon.put`/`polygon.remove`,
     `image.put` — write the new version or tombstone with `seq =
++last_seq`; `polygon.put` creates its image row when missing and
     keeps `live_polygons` in step;
   - `history.clear` / `image.clear` — move the marker forward and
     tombstone every live phrase / polygon of the image whose
     `effective_at ≤ effectiveAt` — on a tie the removal wins (ADR-0009;
     the plan had `<`, which let a version tied with the clear survive
     while a later-arriving put at that time lost, T403) — each with its
     own `seq`;
   - a `polygon.put` that would make a 501st annotated image (an image
     whose `live_polygons` goes from 0 to 1 while the count is 500) →
     outcome `over-quota`, nothing written (FR-027).
4. **Caps** (after the batch) — more than 100 live phrases → the least
   recently changed (`effective_at`, then `phrase`) become tombstones;
   more than 20 live polygons on an image → the least recently changed
   become tombstones and the image is listed in `trimmed` («Open
   questions» 2). The same rules as the device's, so a device that
   applies the result agrees (FR-006, FR-026).
5. **Receipts** for `applied` and `superseded`.

As built (T404):

- Each answer's `record` is read **after** the caps, so it is the item's
  current record — the same thing a receipt answers with later.
- A **range clear** (`history.clear`, `image.clear`) is answered without
  a `record`: there is no one item to return, and its tombstones arrive
  with the pull that follows every push. `changeResultSchema` makes
  `record` optional on `applied` and `superseded` for this (T400's
  contract required it).
- A put is compared with the item's **own version first**, then with the
  range marker (T409: the other order let a put older than a clear, arriving
  after a newer use of the item, be "superseded by the marker" and
  tombstone that newer use). A put superseded by the marker — the item
  holds nothing newer — of an item the account has no tombstone for
  writes one at the marker's time, so the device that sent it learns the
  item is gone (the answer's record).
- A **cap** tombstone keeps the evicted version's own `effective_at` (a
  later use brings the item back, as with any removal); its `change_id` is
  the batch's last change.
- `polygon.remove` uses the stored polygon's image, not the change's
  `imageId`; `polygon.put` fills an image placeholder from its `image`.
- The data versions come from an injection token, `SYNC_DATA_VERSIONS`
  (`{ current, oldest }`, default from the constants), so a test can make
  `sync.client-outdated` reachable.

**Response `200`** (a batch of outcomes, nothing addressable is created):

```json
{
  "data": {
    "results": [
      {
        "id": "0b6d…",
        "outcome": "applied",
        "record": { "seq": 41, "kind": "polygon", "key": "7f3a…", "removed": false, "polygon": { "…": "…" } }
      },
      {
        "id": "9c1e…",
        "outcome": "superseded",
        "record": { "seq": 38, "kind": "phrase", "key": "moon landing", "removed": true }
      },
      { "id": "a4f2…", "outcome": "over-quota" }
    ],
    "trimmed": [{ "imageId": "PIA12235", "title": "Gale crater" }],
    "quota": { "annotatedImages": 500, "limit": 500 },
    "serverTime": 1764850000000,
    "dataVersion": 1
  }
}
```

**Errors:** 401 ×3 · 422 `validation.failed` · 422
`sync.polygon-image-changed` · 409 ×2 (`client-outdated`,
`server-outdated`) · 413.

### `GET /sync/changes?since=&limit=&dataVersion=` — pull — FR-003, FR-009, FR-021 (first fill), FR-026

**Request:** `pullQuerySchema`. Returns every record of the account —
live or tombstone, of the three tables — with `seq > since`,
in `seq` order, at most `limit`; `cursor` is the last returned `seq` while
`hasMore`, and the account's latest `seq` on the last page (T405: the plan
had "the last returned `seq`, or `since` when none" — a range clear that
tombstoned nothing has a `seq` but no record, and a device that never
moved past it would not floor its next changes after the clear). `since = 0` is the full copy, used after sign-in and
after `sync.cursor-ahead`. As built (T402): each table is read in `seq`
order up to `limit` on its `(account_id, seq)` index and the three runs
are merged — the first `limit` of the merge are the first `limit` of a
`UNION ALL`, with typed rows and no hand-written SQL.

**Response `200`:**

```json
{
  "data": {
    "records": [
      {
        "seq": 42,
        "kind": "phrase",
        "key": "moon landing",
        "removed": false,
        "phrase": {
          "phrase": "moon landing",
          "firstUsedAt": 1764763200000,
          "lastUsedAt": 1764850000000,
          "useCount": 3,
          "openCount": 1,
          "lastMatchCount": 412
        }
      },
      { "seq": 43, "kind": "polygon", "key": "7f3a…", "removed": true, "imageId": "PIA12235" }
    ],
    "cursor": 43,
    "hasMore": false,
    "quota": { "annotatedImages": 12, "limit": 500 },
    "serverTime": 1764850000000,
    "dataVersion": 1
  }
}
```

**Errors:** 401 ×3 · 422 `validation.failed` · 409 ×3 (`client-outdated`,
`server-outdated`, `cursor-ahead`).

### Swagger

Both routes document their `2xx` with `@ApiDataSchemaResponse(schema)` —
the contracts' `pushResultSchema` / `pullResultSchema` in the `{ data }`
envelope — `422` with `@ApiValidationFailed()`, the three `401`s with
`@ApiSessionRequired()` (`auth.openapi.ts`, now exported from the auth
`index.ts`) and the `409`s / `413` with `@ApiErrorResponse`. Views:
`PushResultView`, `PullView` (`views/`).

As built (T407): `zod/mini` schemas carry no `~standard.jsonSchema`, so
Swagger skipped them silently — request body, query and answers alike.
`setupSwagger` passes `zodMiniSchemaConverter`
(`common/openapi/standard-schema.converter.ts`, Zod's `toJSONSchema`) as
`standardSchemaConverter`; Zod classic schemas still convert themselves.
The answers are documented from the shared schemas rather than from view
classes that would repeat them (`@ApiDataResponse(View)` documents a class's
`@ApiProperty`s); no `SyncRecordView`: records are the contract's
`SyncRecord`, built field by field from the rows by the repository, so no
column (account id, change id, counters) reaches the client.

**As built (T473, QA 2026-12-04).** The pull's query numbers travel as
digits, so their OpenAPI schema is the string with its pattern; the bounds
of the number each carries are added as `minimum`/`maximum` through Zod's
global registry (`since` ≥ 0, `limit` 1–1000, `dataVersion` ≥ 1), and
`limit` falls back through a prefault of `"500"`, which Zod documents as
`default` — a plain default on a transforming schema is left out of the
input schema. Checked by `test/docs.e2e-spec.ts`.

## Web

### Dependencies on the auth web half (`docs/specs/auth/accounts/plan.md` § Web)

Sync is built after it and uses only its public entry and core seams:

| From the auth web half                                                                                     | Used for                                                   |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `selectSession` (`checking` \| `signed-in` + account \| `signed-out` + reason \| `unavailable`)            | the reconcile rules below (FR-017, FR-018, FR-021, FR-024) |
| `accountActions.signInSucceeded`, `signUpSucceeded`, `signedOut`, `accountDeleted({ way })`, `sessionLost` | the same, as events                                        |
| `ACCOUNT_API_BASE_URL` (`/api/v1`, dev proxy), `withCredentials: true`                                     | `SyncApi`                                                  |
| `AppError.apiCode`; `core/http/session.interceptor.ts` reporting `401`s of sync's requests too             | error mapping, FR-017, FR-024                              |

Two additions this plan asks of it (tasks T426, T427): the signed-out
`reason` `deleted-here` keeps the deletion `way` in the state (FR-016 of
accounts decides whether the device keeps its copy); and `signOut$` asks
`SignOutChecks.confirm()` (`core/auth/sign-out-checks.ts`, a root service
sync registers a check with) before `DELETE /sessions/current` — the
FR-022 warning. `confirm()` is cold and asks the registered checks one
after another, stopping at the first refusal; a check that fails is
logged and counts as agreeing, so a bug never locks a user into an account
on a shared computer. A refusal dispatches `accountActions.signOutCancelled`
(new, T427), which puts the sign-out operation back to idle; the session
stays. Sync imports `features/account/index.ts` only;
account never imports sync.

### Registration (ADR-0002)

`app.routes.ts` gets one componentless parent route around every page —
its only top-level route, `path: ''` — lazily loading the search,
annotations and sync domains together: `providers: [...HISTORY_PROVIDERS,
...ANNOTATIONS_PROVIDERS, ...SYNC_PROVIDERS]`, children the `''` →
`search` redirect, `search`, `account`, `privacy`. Reason:
sign-out, deletion and the sign-out warning happen on `/account`, and a
device copy must be removed there (FR-021, FR-022) — with the tier 1
stores on `/search` only, a deep-linked `/account` would sign out with
nothing listening. Root registration is ruled out by the measured cost
(HANDOFF → Deviations, 2026-12-03: +229 kB raw). The history providers
move out of `SEARCH_ROUTES` into `HISTORY_PROVIDERS`
(`features/search/history.providers.ts`, exported by the search index);
the typeahead state stays on `search`. Measured (T413): initial bundle
477.12 → 477.26 kB raw. The header's sync indicator is
rendered inside `@defer (when accountHeader().status !== 'checking')` in
`app.component.html` (as built, T424: `on idle` added 2.5 kB raw of idle
trigger runtime to the initial bundle; `when` reuses the account menu's),
so no sync code reaches the initial bundle. As built (T462): the sync wire
schemas' Zod kinds had still reached `main` (487.64 kB raw), because the
account and error-envelope schemas imported Zod there and the bundler keeps
each Zod module whole in the first chunk that imports it; those two now use
hand checks (`core/validation/checked.ts`), Zod lives only in lazy chunks,
and the initial bundle is 444.98 kB raw (118.01 kB transfer). The indicator selects its own
view (`selectIndicatorView`, which reads a root state without sync as
off), because the shell must not import sync's selectors. As built (perf
item 1, 2026-12-05): the three domains stay out of the initial bundle, but
the built `index.html` preloads their chunks and the search page's
(`<link rel="modulepreload">`, added by `apps/web/scripts/preload-first-page.mts`,
the last step of `pnpm build`, from the metafile of `ng build --stats-json`),
so `/` → `/search` fetches them alongside `main` instead of in four rounds
of `import()` after it; the account and privacy pages stay lazy.

### State (`features/sync/state/`, key `sync`)

```ts
interface SyncState {
  readonly owner: string | null; // account id the device copy belongs to (FR-018)
  readonly sessionAccountId: string | null; // last signed-in account, to know whose copy a sign-out removes
  readonly cursor: number; // applied up to this seq
  readonly pending: number; // outbox entries of the owner, held ones included
  readonly held: number; // waiting for the quota (FR-027)
  readonly inbox: readonly SyncRecord[]; // pulled or answered, not shown here until the user's action ends (FR-010)
  readonly inboxCursor: number | null; // cursor of the last page not stored yet; storing or applying moves `cursor` there
  readonly online: boolean; // the browser's last word on the network (FR-015, FR-020)
  readonly lastSuccessAt: number | null;
  readonly phase: SyncPhase;
}

type SyncPhase =
  | { status: 'off' } // not signed in, or a copy without an account
  | { status: 'combining' }
  | { status: 'up-to-date' }
  | { status: 'sending' }
  | { status: 'waiting'; reason: 'offline' | 'quota' }
  | { status: 'failed'; reason: SyncFailure; retryAt: number | null };

type SyncFailure =
  | 'session-expired' // act: sign in again (FR-017)
  | 'reload-required' // act: reload (FR-026: newer data, or the server refused this version)
  | 'unreadable' // act: reload; the account holds data this version cannot read
  | 'rejected' // act: reload; the server refused a batch as such (413, another 4xx) — a 422 drops changes instead (T505)
  | 'unavailable'; // no action: retrying (FR-016)
```

`SyncPhase` and `SyncFailure` are declared in `data/sync.models.ts`,
because the stored `SyncMeta.status` is a `SyncPhase`. A failed request
becomes a `SyncError` (`toSyncFailure`, `data/sync-errors.ts`): `offline`
(nothing reached a server — `waiting: offline`), `cursor-ahead` (pull again
from 0) or `failed` with a `SyncFailure`; only `offline` and `unavailable`
are retried by the back-off. `SyncApi` sends `dataVersion =
SYNC_DATA_VERSION` (1, `packages/contracts/src/limits.ts`, read by both
apps) and treats an answer in a newer version like `409
sync.client-outdated`; a pull page whose own fields fail
(`pullPageSchema`, strict) or whose readable records are not after
`since`, in order, up to its `cursor`, is unreadable. **As built (T494,
re-review 2026-12-05).** The records of a page are read one by one
(`readPullRecords` in `packages/contracts`, after the version check): one
this version cannot read — an id over the 200-character bound stored
before it, a polygon outside its image's frame on the same page — is
skipped and logged with its place, `seq`, kind and the failing field's
code and path (never its content, so no phrase reaches the log); the rest
is applied and the cursor moves past the page. The skipped record stays
in the account: the device neither applies, overwrites nor removes it.
Before, one such record failed the page and sync stalled for good.

The reducer (`syncFeature`, `createFeature`) settles the phase when
nothing is in flight — the last pull page, a count change while settled:
offline → `waiting: offline`; changes not yet sent → `sending`; only held
ones → `waiting: quota` (FR-027: "whenever `held > 0` and nothing else is
being sent"); else `up-to-date`. A failure that needs the user (every
reason but `unavailable`) is not hidden by going offline. `inboxCursor`
exists because push answers also land in the inbox, and their `seq`s must
never move the cursor past records not pulled yet. `sessionAccountId` is
set from `accountActions.sessionConfirmed`, `signInSucceeded` and
`signUpSucceeded`.

**As built (T502, QA re-test 2026-12-05 BUG 3).** A push refused for now
(`failed: unavailable` with a `retryAt` — a throttle's `Retry-After`, the
service out of reach) while changes are still to send stays the state
until the push starts again: the pull that follows every retry neither
shows "Sending…" while it runs nor settles the state when it ends (it
still records the success time). Before, the header said "Sending…" for
the whole throttle wait with no request in flight. The `retry` effect
likewise keeps a push's wait when a pull succeeds; only a push that starts
or succeeds, a reconnection or the copy leaving cancels it — before, the
pull's success cancelled the push's retry, which then waited for some
other trigger.

**As built (T505, owner 2026-12-05 on QA re-test 2 BUG 2: "Limit after
rebasing + queue").** T502's rule now covers every push failure, not only
a throttle: while the phase is `failed` (any reason) and changes are still to
send (`pending > held`), a pull neither shows "Sending…" when it starts nor
settles the state when it ends (`isPushHeldUp`); only a push that starts
again moves it. QA saw "Sending…" for 20 s and more after a reload: the push
was refused (`failed: rejected`), then the pull at start settled the state
on `pending > held` → "sending" with nothing in flight and nothing to send
it. A refused change no longer leaves the push stopped at all (§ Effects,
`changesRefused`), so this is what remains for a push answer this version
cannot read and for `413`.

`selectSyncView` derives what the indicator renders (`SyncView`: status,
`isVisible`, `isBusy`, label, detail, action `sign-in` \| `reload` \|
none with its label, pending count, last success; words in
`data/sync-messages.ts`) (FR-020). `selectPendingChanges` is what a
sign-out would lose (FR-022). `selectUserBusy(gestureActive,
suggestionsOpen)` builds the gate from the two selectors the annotations
and search entries export (T411, T412), so sync never reads their state
shapes.

### Actions (`sync.actions.ts`, `createActionGroup({ source: 'Sync' })`)

`started({ meta, outbox })`, `ownerAdopted({ accountId })`,
`combineStarted`, `combineFinished({ summary, owner, cursor, outbox })`,
`combineFailed({ error })`, `changesQueued({ outbox })`,
`outboxChanged({ outbox })`, `pushStarted`, `pushSucceeded({ results,
trimmed, quota, at, outbox })`, `pushFailed({ error, retryAt })`,
`changesRefused({ count, outbox })` (T505),
`pullRequested`, `pullStarted`, `pageReceived({ records, cursor,
hasMore, quota, at })`, `inboxStored({ cursor })` (T490), `inboxApplied({
cursor })`, `pullFailed({ error,
retryAt })`, `connectivityChanged({ online })`, `deviceCopyRemoved({
reason })` (`signed-out` \| `account-deleted` \| `other-account`),
`ownerReleased` (deleted here by email: outbox and meta go, the copy
stays), `otherAccountConfirmed`, `otherAccountCancelled`,
`metaChangedElsewhere({ meta })` (`null` when another tab removed it).
`error` is a `SyncError`. The outbox counts travel as `outbox: { pending,
held }` read from storage after each write, so every path (queue, answer,
quota release, another tab) sets the same numbers; `outboxChanged` covers
the paths without a new change. `pullRequested` is the push's "then pull"
(plan «Effects»).

New tier 1 actions, handled by their own reducers and persisted by their
own `persist` effects, **never tracked** as local changes:
`historyActions.remoteApplied({ upserts, removals })`,
`historyActions.remoteHeld({ upserts, removals })` (T490),
`historyActions.suggestionsToggled({ open })`,
`annotationsActions.remoteApplied({ images, polygons, removedPolygonIds
})`, `annotationsActions.remoteHeld(…)` (T490),
`annotationsActions.gestureChanged({ active })`. `hydrated` (both)
stays the way a whole copy is replaced (combine, sign-out, another tab).

### Effects (`sync.effects.ts`, functional)

| Effect         | On                                                                                                                                                                                                                           | Does                                                                                                                                                                                                                                                                                                                                                                                                                                               | FR                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `start`        | effects start (deferred one-shot)                                                                                                                                                                                            | reads `SyncMeta` and the outbox count; a `phase: 'combining'` meta re-copies `staged` → `started`                                                                                                                                                                                                                                                                                                                                                  | FR-005, FR-015                         |
| `reconcile`    | `selectSession` (distinct), `started`                                                                                                                                                                                        | applies the table in «Session reconcile»                                                                                                                                                                                                                                                                                                                                                                                                           | FR-017, FR-018, FR-021, FR-024         |
| `track`        | every action, with `concatLatestFrom` of the two persistable snapshots                                                                                                                                                       | when `owner` is set: `diffSnapshots(previous, next)` → outbox entries (`madeAt = clock()`, `baseCursor = cursor`); `cleared` → one `history.clear`, `imageCleared` → one `image.clear`; untracked actions (`hydrated`, `remoteApplied`, `remoteHeld`) only move the baseline; without an owner nothing is recorded (FR-001)                                                                                                                        | FR-001, FR-008, FR-013                 |
| `push`         | `changesQueued` debounced `pushDelayMs` (1 s), `started`, `connectivityChanged(true)`, page return, quota freed, retry timer — leader tab only                                                                               | batches of ≤ 100, newest entry per item only (older ones of the same item are deleted unsent — the later state wins whole, ADR-0009); `sentAt = clock()` at send; results applied as remote records unless a newer entry for that item waits; acknowledged entries deleted; `over-quota` entries marked `held`; a `422` deletes the changes it names → `changesRefused` and the rest goes on (T505); then `pullRequested`                          | FR-008, FR-009, FR-015, FR-016, FR-027 |
| `pull`         | `started`, page return (`visibilitychange` → visible), `connectivityChanged(true)`, after each push, retry timer — leader tab only; a follower asks the leader (T470)                                                        | pages until `hasMore` is false; every page validated (FR-026); records go to `inbox`; `exhaustMap` with one re-run if asked again while running                                                                                                                                                                                                                                                                                                    | FR-009, FR-026                         |
| `applyInbox`   | `inbox` non-empty — on a page, a push answer, a queued change, the gesture or the panel toggling                                                                                                                             | user not busy: `applyRemote(inbox, pendingItemKeys)` → `historyActions.remoteApplied` + `annotationsActions.remoteApplied` → `inboxApplied({ cursor })`, cursor saved; user busy (`selectUserBusy`): the same result as `remoteHeld` (stored, not shown) → `inboxStored({ cursor })`, cursor saved, the inbox kept until the action ends (FR-010, changed 2026-12-04, T490); items with a waiting local change are skipped — the push decides them | FR-009, FR-010, FR-011, FR-019         |
| `retry`        | `pushFailed`, `pullFailed` with a retryable error                                                                                                                                                                            | `backoff(attempt)`: 5 s, 10 s, 20 s … at most 5 min; reset on success; an `online` event retries at once — FR-015's 10 s count from the device's own connection returning, an account back while the device stayed online is found by the back-off (owner 2026-12-04, T480)                                                                                                                                                                        | FR-015, FR-016                         |
| `combine`      | `combineStarted`                                                                                                                                                                                                             | full pull (from 0) kept in memory → `combine(local, account, offset)` → `staged` written in one `setItem` → tier 1 keys + outbox entries written → `hydrated` (both) → `owner` set, `phase: 'ready'` → `combineFinished({ summary })` → push                                                                                                                                                                                                       | FR-005, FR-006, FR-007                 |
| `notify`       | `combineFinished` (or the combine notice key, T500), first `held` > 0, `pushSucceeded` with `trimmed`, `changesRefused` (T505) — these two said where the user is (T508), `deviceCopyRemoved({ reason: 'account-deleted' })` | one `MatSnackBar` message each, polite live region: "Added 12 phrases and 3 images to your account" + "Kept the 20 most recently changed polygons on: Gale crater, …" (FR-007); "An image did not fit in your account (500 images); its polygons wait on this device" — once until the quota frees (FR-027); "Your account refused N changes; they stay only on this device" (FR-015, T505); the FR-024 notice                                     | FR-007, FR-015, FR-024, FR-027         |
| `status`       | `online`/`offline` events, every sync action                                                                                                                                                                                 | `connectivityChanged`; the leader writes `status` and `lastSuccessAt` into `SyncMeta`; other tabs follow through `metaChangedElsewhere` (storage event) — the same state in every tab within 1 s                                                                                                                                                                                                                                                   | FR-019, FR-020                         |
| `signOutCheck` | registered with `SignOutChecks` when effects start                                                                                                                                                                           | `pending > 0` → dialog "N changes have not reached your account yet. Signing out now loses them." with **Wait for them** (default, `cdkFocusInitial`) and **Sign out anyway**; Wait resolves `false` and pushes at once                                                                                                                                                                                                                            | FR-022                                 |
| `otherAccount` | `reconcile` meeting another account's copy                                                                                                                                                                                   | dialog "This device holds another account's data; its N unsent changes will be lost." — **Continue** → `deviceCopyRemoved`, then adopt (full pull); **Cancel** (default) → `accountActions.signOutRequested` for the new session, the old copy stays                                                                                                                                                                                               | FR-018                                 |

**As built (T422).** A tab pushes and pulls only while its copy belongs
to the account signed in on it (`selectCanSync`: `owner` = the session's
account) and it leads; the moment both become true — the app opened with
the owner signed in, the owner signed in again (FR-017), the leading tab
closed (FR-019) — it pushes and pulls (`becameReady`), so `started` itself
triggers neither and no request leaves before the session is known. One new
action, `syncRequested` ("push what waits, then pull, now"), is what the
back-off timer, the sign-out warning's **Wait for them** and the push and
pull triggers share. `status` is split into `connectivity` (the browser's
network events), `status` (the leader writes the meta after every sync
action except `metaChangedElsewhere`, only when its owner, cursor, state or
last success changed — those fields compared, the stored meta read only then;
re-review 2026-12-05, T493) and
`followOtherTabs` (the meta key and the outbox keys of other tabs —
`BrowserStorage.changesUnder(prefix)` / `SyncStorage.outboxChanges()` — so
the leader pushes what a follower queued and every tab shows the same
counts); `releaseHeld` frees held entries when a push or pull says the
quota has room (FR-027). The device clock is `SyncClock` (never the same
millisecond twice in a tab, so the newest change of an item is
unambiguous), change ids come from `ChangeIds` (a UUID even without
`crypto.randomUUID`), and `SyncAttempts` counts the retries made in a row
for the back-off — one step each time the `retry` timer fires (or the
combine's own retry timer, re-review 2026-12-05, T491), not one per
failed request, since a retry's push and pull both fail while the account is
out of reach (QA 2026-12-04: the waits had been 5, 20, 80 s; T471). Pull and push re-run once when asked while running
(`runOnceMore`). `start` is the last effect of the group, so the others
subscribe before `started`. The pure outbox rules (`outboxCount`,
`nextBatch`, `pendingItemKeys`, `toOutboxEntries`) are in
`data/outbox.ts`.

**As built (T423).** `combine` runs in the leading tab only (the others
follow its meta, FR-019), reads the device's snapshot when the full pull
has arrived (a change made while pulling is not lost), and stops when the
session changes. A browser that refuses the staged copy fails it with the
new `SyncFailure` `storage-full` ("Sync stopped — browser storage is
full"; tried again at the next sign-in); an unreachable account fails it
with `unavailable` and it is tried again with the back-off. `start`
finishes a staged combine before `started` and repeats its notice.

The leader is elected with the Web Locks API (`navigator.locks.request(
'nasa-search.sync.leader')`, held while the tab lives); without it every
tab pushes and pulls, which receipts make harmless (FR-019). `SyncLeader.
isLeader$` asks for the lock on its first subscription only (a signed-out
tab never competes), replays `false` while waiting and `true` once held,
and lets go when the app is destroyed; a refused lock makes the tab lead
and is logged. `backoff(attempt, config)` is the wait before the
`attempt`-th retry (1-based), without jitter.

**As built (T472, QA 2026-12-04).** The quota notice is said by the tab
the user sees, not by the tab that pushed: the leader is often in the
background, where the notice went unseen while the flag was set. `notify`
watches the held count (every tab follows it from the outbox keys) and the
page's return; while the owner's changes are held, this page is in front
(`PAGE_VISIBLE`, `core/lifecycle/`) and the meta says the notice was not
shown, it shows it through `SyncNotices` — whose `show()` now resolves
whether the snack bar opened — and sets `quotaNoticeShown` only then. The
limit it names is `MAX_ANNOTATED_IMAGES`, moved to
`@nasa-search/contracts` (`limits.ts`) and re-exported by the API's
`sync.constants.ts`, because a follower has no push answer to read it from.

**As built (T470, QA 2026-12-04).** A following tab never talks to the
account, so the moments of FR-009 that happen in it — the app opened with
the owner signed in, the tab back in the foreground — reach the leader as
a request: `askLeader` calls `SyncLeader.askToSync()`, which posts on a
`BroadcastChannel` named like the lock, and the leader's `answerOtherTabs`
turns `SyncLeader.asked$` into `syncRequested` (push what waits, then
pull). What the leader pulls reaches the follower through the shared
storage, as every other change between tabs does (history and annotations
re-hydrate on `storage` events), so pushing stays exactly-once and the
cursor has one writer. A browser with Web Locks but no `BroadcastChannel`
could not ask, so there every tab leads. A connection returning and the
tab's own changes need nothing new: every tab sees the `online` event,
and the leader pushes what a follower queued, then pulls.

**As built (T490, FR-010 changed 2026-12-04: "Pause only for the tab with
the action").** A busy leader no longer holds the other tabs back. When the user
is mid-action in the leading tab, `applyInbox` hands what the inbox would
apply to the two tier 1 stores as `remoteHeld` and moves the cursor at once
(`inboxStored`, saved by `status`); each store keeps it in `heldRemote`,
which its display does not read, and its `persist` writes the stored view
(`selectStoredEntries`, `selectStoredAnnotations`: the shown collections
with the held records applied), so the other tabs re-hydrate from storage
as for any other write. The inbox stays; when the action ends `applyInbox`
applies it (`remoteApplied`, which ends the hold) and `inboxApplied`. A
store is told only when it holds something or did (each `remoteHeld`
replaces the last), and a queued change recomputes the hold, so an item the
user changes meanwhile is left to the push. The hold lives in the store, not
in a write of sync's own, so a write of this tab meanwhile — a phrase
remembered while typing — carries the held records instead of overwriting
them after the cursor passed them; a whole copy (`hydrated`) ends a hold,
since the stored copy already has it. `track` compares the shown
collections and treats `remoteHeld` as untracked, so nothing held is sent
back; a change made meanwhile carries the advanced cursor and so counts as
newer than the held version of its item, as a gesture's end already does.
The FR-017 hide keeps the stored view (`selectShownCopy`), held records
included. A follower's display waits through its own cross-tab `sync`
effects, as before.

**As built (T505, FR-015 changed 2026-12-05, owner on QA re-test 2 BUG 2:
"Limit after rebasing + queue").** A push the account refuses as invalid
(`422`: `validation.failed`, `sync.polygon-image-changed`) no longer stops
sync with `failed: rejected` and the change kept: sent again it is refused
again, so it blocked every change after it, and "reload" did not help. The
`push` effect reads the refused changes from the error's `fieldIssues`
(`changes.<i>.…`, the batch's order — `refusedEntries`, `data/outbox.ts`),
removes them from
the outbox, logs the count and the fields (never a payload), dispatches
`changesRefused({ count, outbox })` and goes on: the rest of the batch and
the next batches, then the pull. The device copy keeps its data. `notify`
says `SYNC_NOTICES.refused(count)` — "Your account refused 1 change; it
stays only on this device." / "Your account refused N changes; they stay
only on this device." — in the tab the user sees, once (T508). Other failures (`413`, a `4xx` without our envelope, an unreadable
answer) keep `failed`, now shown as such until the push starts again (§
State, T505). **T507 (owner 2026-12-05: "«Stopped — reload»").** A
`422` that names no change of the batch drops nothing — T505 dropped the
whole batch on a guess: the changes stay queued and the push fails as
`rejected` ("Sync stopped — reload the page"), as before T505.

### Session reconcile (`reconcile`) — FR-005, FR-017, FR-018, FR-021, FR-024

| Session (auth web half)                                                                                                                    | `owner`                 | Then                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `checking`, `unavailable`                                                                                                                  | any                     | nothing; with an owner the state is `waiting: offline` or `failed: unavailable`                                        |
| `signed-in` (id)                                                                                                                           | `id`                    | resume: push, then pull (FR-017 — waiting changes are sent after signing in again)                                     |
| `signed-in` (id)                                                                                                                           | `null`, device empty    | adopt: `owner = id`, `cursor = 0`, full pull                                                                           |
| `signed-in` (id)                                                                                                                           | `null`, device has data | `combineStarted` (FR-005)                                                                                              |
| `signed-in` (id)                                                                                                                           | another id              | `otherAccount` dialog (FR-018)                                                                                         |
| `signed-out`: `signed-out`, `signed-out-elsewhere`, `deleted-elsewhere` (changed 2026-12-05: a deletion in another tab, treated as before) | `sessionAccountId`      | `deviceCopyRemoved`: outbox, meta and both tier 1 keys removed, both stores `hydrated` empty (FR-021, SC-010)          |
| `signed-out`: `deleted-here`, way `password`                                                                                               | that account            | as sign-out (accounts FR-016)                                                                                          |
| `signed-out`: `deleted-here`, way `email`                                                                                                  | that account            | outbox and meta removed, the copy stays as data without an account (accounts FR-016)                                   |
| `signed-out`: `account-deleted`                                                                                                            | any                     | outbox discarded, copy removed, notice "This account no longer exists; its data was removed from this device" (FR-024) |
| `signed-out`: `session-expired`, `none`                                                                                                    | set                     | hide the copy, keep the outbox; `failed: session-expired` with "Sign in again" (FR-017, changed 2026-12-04)            |

**As built (T423).** `reconcile` waits for `started`, then reads the
session stream (a re-check of the same account is no news). The account
whose sign-out removes the copy is the one signed in just before in that
stream — the reducer's `sessionAccountId` misses a session confirmed before
the lazy sync chunk registered. The owner signed in again needs nothing
here: `becameReady` (T422) pushes and pulls, and the reducer clears the
`session-expired` failure. `signed-out` / `signed-out-elsewhere` /
`deleted-here` of another account than the owner, `session-expired` and
`none` dispatched a new action `signInNeeded` (FR-017: "Sign in again";
replaced by `copyHidden` in T460).
`unavailable` and `checking` do nothing. The other-account question is
asked by `reconcile` itself (`components/sync-dialogs.ts`); the
`otherAccount` effect acts on the answer. The device copy is written and
removed by `SyncDeviceCopy` (`data/device-copy.ts`): `finishCombine`,
`remove` (outbox, meta and both tier 1 keys), `release` (outbox and meta).

**As built (T460, FR-017 changed 2026-12-04).** An expired session hides
the account's copy instead of showing it with "Sign in again":

- **The gate.** `DeviceCopyGate` (`core/auth/device-copy-gate.ts`) says
  whether the history and polygons may be shown; their `hydrate` waits for
  it, their cross-tab `sync` waits for it, and their `persist` writes
  nothing while it is shut. `SYNC_GATE_PROVIDERS` (sync's index, first in
  the parent route's providers, ahead of the history's and annotations'
  effects, which start in provider order) shuts it at start-up when the
  stored meta names an owner, a staged combine or a hidden copy — the
  persisted word, since the stores show nothing yet. `start` opens it when
  the meta has no owner; `reconcile` opens it once the session decides:
  the owner signed in, `unavailable` (the session has not been found
  ended, and the device works on its copy offline, FR-015), a removal, or
  a hide. It stays shut while the other-account question is open.
- **Hide** (`signed-out` with `session-expired`, `none`, or another
  account's sign-out or deletion; `SyncDeviceCopy.hide`): the stores'
  copy is written first when the page shows it (it is newer than the
  debounced write; before the gate opened storage holds the whole copy),
  then both documents move into `meta.hidden` in one write, then the tier
  1 keys are removed; the stores are `hydrated` empty and `copyHidden({
outbox })` leaves sync with no owner, the hidden owner's count and
  `failed: session-expired`. `track` queues nothing without an owner, nor while the gate is shut (the start-up window before the session is known), so
  work done meanwhile stays on the device without an account. A browser that cannot hold the copy twice for that moment leaves it in place and
  keeps the gate shut (logged), and says so: `storageRefused` after `copyHidden`
  shows `failed: storage-full`, which the reducer accepts for a copy set aside
  as for an owned one (re-review 2026-12-05, T492). The owner signing in again
  shows the copy in place with nothing to write (`copyRestored` clears the
  failure); a reload tries the hide again, which succeeds once space is free. `start` finishes a hide a reload
  interrupted (`finishHide`: a tier 1 document identical to the hidden one
  is removed).
- **Restore** (the hidden copy's owner signs in): with nothing made
  meanwhile the documents return verbatim, then the meta
  (`SyncDeviceCopy.unhide`, in that order) → `hydrated` (both) and
  `copyRestored({ meta, outbox })`; `becameReady` pushes and pulls. With
  work made meanwhile, it joins as device data (FR-005): `combine(meanwhile,
hidden copy, 0)` — both on the device's clock — staged and written out
  like the first-sign-in combine, changes at the hidden copy's cursor,
  `combineFinished` and its FR-007 message. A copy that is already the
  owner's in storage (another tab restored it) is followed.
- **Another account** (FR-018) over a hidden copy: the dialog counts the
  hidden owner's waiting changes; **Continue** removes the hidden copy and
  its outbox (`release`) and what the device shows joins the new account
  (combine, or adopt when empty); **Cancel** keeps it hidden.

**As built (T500, QA re-test 2026-12-05 BUG 1).** With several tabs open,
every tab asked the FR-018 question, and the leading tab — the only one
that combines — waited on its own unanswered dialog; answered there after
the signing-in tab had let the hidden copy go, it found no hidden copy,
took the device's data for the other account's shown copy and removed it.
Now:

- **Asked once.** The question is asked by the tab where the account
  signed in (or signed up, or the app opened and checked the session);
  a tab that heard of the session from another tab
  (`accountActions.sessionChangedElsewhere` before it) does not ask. The
  latest of these origin actions decides, and `reconcile` reads the session
  after each action rather than as the store changes (the store changes
  before the effects see the action): a sign-in on a tab that had heard of
  the previous session from another tab — the leader met the ended session
  and told it — is that tab's own, and it asks (QA re-test 2 2026-12-05
  BUG 1: judged by the earlier origin, no tab asked and the leader never
  combined). It
  waits until the stored meta no longer names the other account — the
  answer given there — and then follows without writing anything: it
  re-reads the device copy from storage (`hydrated`), and adopts or
  combines as the asking tab did; the leading tab runs the combine
  (FR-019). A session change ends the wait (Cancel signs the new account
  out). An open question also ends when the answer lands from another tab
  (two tabs opened at once) or the session changes: `LazyDialog.confirm` closes
  a dialog nobody waits for any more.
- **Never removed twice.** `otherAccount` decides on what is left: a hidden
  copy is released; another account's copy still shown (state or meta
  owner) is removed; nothing of the other account left means another tab
  answered first, and the device's data joins the account (or is followed,
  when the meta already names it). `SyncDeviceCopy.remove` deletes the
  tier 1 keys before the meta, so a tab that sees the meta gone never
  finds the other account's data left as data without an account.
- **Said where the user is.** The FR-007 message is carried in the meta
  under a key of its own (`<meta key>.combined-notice`, written by
  `finishCombine` before the meta, removed with it; never in the meta, whose
  leader writes from an older read would bring a taken notice back —
  verify 2026-12-05) and said by a tab the user sees — the tab that combined when in
  front, else the first tab in front that hears of it or comes back —
  which takes it from storage before saying it, as the quota notice
  (T472) is. **T508 (owner 2026-12-05: "Yes, to the visible tab").** What a
  push did — changes refused (T505) and images trimmed («Open questions» 2) — goes the same way: the leader's `notify` writes one `SyncNotice`
  per event under `<meta key>.notice.<id>` (`SyncStorage.saveNotice`; `at`
  from `SyncClock`, so they keep their order), and a tab in front — the
  leader itself, or the first that hears a notice key change or comes back
  — takes them all (`takeNotices`, oldest first, each removed as read) and
  says them. Before, both were said by the leader only, unseen when it was
  in the background. `removeMeta` removes them: the trim names the
  account's images (FR-021).

**As built (T461, web review 2026-12-04).** Every write of sync's that the
browser can refuse says so: `SyncStorage.putEntry` and `saveMeta` return
`false` when refused (never without any storage — the app then lives in
memory by design), `finishCombine` and `unhide` report `isStored` over the
tier 1 saves, the outbox and the meta; `track`, the push's held entries,
`releaseHeld`, the combine, the restore and the leader's `status` write
dispatch `storageRefused` (`status` once, not after every action). The
reducer shows `failed: storage-full` and keeps it while sync goes on —
only a failure that asks the user to act replaces it — until the page
closes or the copy changes hands. A push answer that acknowledges none of
its batch is a logged `pushFailed` (`unavailable`) with back-off, not a
pull. `SyncLeader` leads alone, logged, also when `navigator.locks.request`
throws instead of rejecting. A follower tab whose meta another tab removed
(`metaChangedElsewhere({ meta: null })`) drops its owner.

### Tracking — `data/diff.ts` (pure) — FR-008, FR-013

`diffSnapshots(prev, next, cause): LocalChange[]` compares the items of
two `TrackedSnapshot`s (`{ phrases, images, polygons }`, structural types
in `sync.models.ts` that `RememberedQuery`, `AnnotatedImage` and `Polygon`
fit) by reference (NgRx state is immutable): a phrase or polygon whose object
changed → `put`; one that disappeared → `remove` (this covers the history
reducer's prefix replacement and its 100-phrase eviction, and the editor's
frame rescale, without repeating their rules); an image whose frame or
title changed, that has a polygon and none of whose polygons is already
sent with it → `image.put` (a rescale is the polygons' `put`s only).
Images without polygons are never sent. `cause` (`TrackedCause`) is the
effect's reading of the action: `history-cleared` → one `history.clear`
instead of the removals, `image-cleared` → one `image.clear` for that
image, `untracked` → nothing. Only the wire fields are sent (`words` and
any other store field stay); a polygon without `changedAt` is sent with
its `createdAt`. Intermediate positions of a move or rotation
never reach the store (editor FR-013), so they are never sent (FR-008).
Cost: one pass over ≤ 100 phrases and the polygons of the store per
tracked action, references only — no serialisation on the keystroke or
pointer path (FR-013, SC-005).

### Applying remote records — `data/apply-remote.ts` (pure) — FR-010, FR-011

`applyRemote(records, pendingKeys)` → `{ history: { upserts, removals },
annotations: { images, polygons, removedPolygonIds } }`, skipping every
item with a waiting local change. The payloads are the wire records
(`PhraseRecord`, `ImageRecord`, `PolygonRecord`): the history reducer
derives `words` itself. Of several versions of one item in the inbox
(pulled pages and push answers arrive in any order) the highest `seq`
wins. Items are keyed by `data/item-keys.ts` (`phrase:<text>`,
`image:<id>`, `polygon:<id>`; the clears `history:clear` and
`image-polygons:<id>` hold nothing back). Reducers apply `remoteApplied`
as given — no prefix rule, no cap (the server applied them); an image whose
last polygon a remote removal takes keeps its frame, as after a local
removal (T463: the next polygon needs it, and an image without polygons is
never sent). **The gate**:
`selectUserBusy = selectGestureActive || selectSuggestionsOpen`; the
canvas reports `interactionChanged(boolean)` (any state but `idle`:
drawing, dragging, rotating, nudging) and the dialog dispatches
`gestureChanged`; the search page's existing `panelToggled` dispatches
`suggestionsToggled`. A gesture's end dispatches `gestureChanged(false)`
**before** its fact (`polygonMoved` …), so held records land first and the
user's action is the newer change (spec Edge Cases, FR-011). The tier 1
cross-tab `sync` effects wait for the same gate, so another tab's write
never moves a polygon under the pointer either. The gate pauses only this
tab's display: what it holds back is stored at once (T490, «Effects»).
**As built (T501, QA re-test 2026-12-05 BUG 2).** A removal is not held:
another tab removing the history document — the account's copy removed at
sign-out or deletion, or hidden at a session's end, or a clear — reaches an
open suggestion panel at once (FR-017, FR-021, SC-010); before, the panel
kept listing, matching and offering the account's phrases until it closed,
and a phrase picked from it was saved as a new phrase without an account.
`BrowserStorage.changes` now says whether another tab wrote the key or
removed it (`StorageChange`: `written` \| `removed`, a whole-storage clear
being a removal); the history's cross-tab `sync` waits for the panel only
on a write, and for the FR-017 gate on both. A removal in the store itself
(`hydrated`, which also ends a T490 hold) was already immediate.

### Combining — `data/combine.ts` (pure) — FR-005, FR-006, FR-007

`combine(local, account, offsetMs, limits)` where `offsetMs = serverTime −
deviceNow` from the full pull and `limits = { maxPhrases, maxPolygonsPerImage,
paletteSize }` come from `HISTORY_CONFIG` and `ANNOTATIONS_CONFIG`; both
sides are `TrackedSnapshot`s (the account's built from the full pull).
Local times are rebased first, so both sides speak the server's clock;
it returns `{ snapshot, changes, summary }` — the combined copy on the
server's clock (what `staged` holds and the tier 1 keys get), and the
changes on the **device's** clock again, because the server rebases every
pushed timestamp by the push's offset (ADR-0009) and server-clock values
would be shifted twice:

- **Phrases**: equal phrases become one — counts added, earliest
  `firstUsedAt`, latest `lastUsedAt`, `lastMatchCount` of the newer use
  (the rule `HistoryStorage.load()` already applies); then
  `keepMostRecentlyUsed(…, 100)`. Changes: `phrase.put` for every phrase
  new to the account or summed; `phrase.remove` for account phrases the
  cap dropped.
- **Polygons**: union by id (one id on both sides → the copy with the
  later `changedAt`); per image, more than 20 → the 20 with the latest
  `changedAt` stay. Account polygons keep their `order`; local ones are
  appended above them in their own order (`order = max + 1 …`) and keep
  their own colour — two of one colour side by side are acceptable (owner
  2026-12-04 on the QA SPEC-GAP, T482; was `order % palette`). An image's frame differs on the two sides → the
  account's frame wins and local polygons are rescaled to it (the
  `frameMeasured` rule). Changes: `polygon.put` for kept local polygons,
  `polygon.remove` for dropped account polygons; dropped local polygons
  are simply not sent. An annotated account image that gains the device's
  title without any polygon being sent gets an `image.put`.
- **Change times** (decision T423, `HANDOFF.md` → Deviations): each
  change is queued with `baseCursor` = the full pull's cursor and `madeAt`
  = the item's own last change on the device's clock (`combinedMadeAt`):
  a phrase's `lastUsedAt`, a polygon's `changedAt`, an account item the
  caps drop its own time shifted back by the offset, a title `now`. The
  server floors every change past the versions and markers its
  `baseCursor` covers, so nothing removed before the sign-in beats the
  device's data (FR-005); a removal made elsewhere while the combine runs
  still wins over older data (FR-012).
- **Id collisions** (T463): a device polygon whose id the account uses on
  another image is left out of both copies (one id, one polygon) and
  counted in `collidingPolygonIds`; the effect logs the count.
- **Summary**: phrases added (local phrases not in the account and
  kept), images added (images with a kept local polygon that had none in
  the account), and every image that lost polygons, with its title (the
  account's, else the local one, else its id).

### Configuration token (`core/config/sync-config.token.ts`)

| Key             | Default                     | FR     |
| --------------- | --------------------------- | ------ |
| `pushDelayMs`   | `1000`                      | FR-008 |
| `retryBaseMs`   | `5000`                      | FR-016 |
| `retryMaxMs`    | `300000`                    | FR-016 |
| `pushBatchSize` | `100`                       | —      |
| `pullPageSize`  | `500`                       | —      |
| `storageKey`    | `'nasa-search.sync.v1'`     | —      |
| `leaderLock`    | `'nasa-search.sync.leader'` | FR-019 |

### UI states

| View                                   | Loading                                      | Error (action)                                                        | Empty               | Data                                                                |
| -------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------- |
| Sync indicator (header, `@defer`)      | `combining`, `sending`: spinner + "Sending…" | `failed`: reason + **Sign in again** or **Reload**, last success time | `off`: not rendered | `up-to-date` ✓, `waiting` (offline / over the quota) with the count |
| Sign-out warning, other-account dialog | —                                            | —                                                                     | —                   | the count and the two choices                                       |

The indicator is a `<button>` that opens a small panel with the state in
words, the last success time and the action; its label is announced
politely on change (FR-020, SC-008). Text only — no colour-only state. As built (T424): **Sign in again** links
to `/account/sign-in?returnUrl=<this page>`; **Reload** calls the new
`PAGE_RELOAD` token (`core/lifecycle/page-reload.token.ts`). The panel
closes as a disclosure popup does (QA re-test 3 2026-12-05): on any
navigation begun while it is open, its own **Sign in again** included (a
`linkedSignal` reset by `NavigationStart`: the app's first navigation can
end after the user opened the panel, and must not close it — 2026-12-05); on Escape wherever focus is, focus then back on the Sync
button; and on a click outside the indicator (`document:` host listeners).
Below Tailwind's `sm` the panel spans the screen under the
header (`fixed inset-x-4 top-15`), from `sm` up it hangs from the button's
right edge (`w-72`): on a narrow screen the button sits left of the account,
and a panel aligned to it ran 67 px past the left edge (QA re-test 2
2026-12-05 BUG 3). The dialogs are `components/sync-dialogs.ts` (T423).

## File structure

```
packages/contracts/                              # «Open questions» 1: owner chose A — `@nasa-search/contracts`
├── package.json                                 # build/prepare: tsc → dist/ (ESM + .d.ts); lint, typecheck, test
├── tsconfig.json, tsconfig.build.json, vitest.config.ts, eslint.config.mjs   # lint: no framework imports, zod/mini only
└── src/
    ├── limits.ts                                # vertex, title, push and pull limits — no zod, so a number never pulls a schema
    ├── history.schemas.ts                       # moved from apps/web (rememberedQueryDtoSchema, persistedHistorySchema)
    ├── annotations.schemas.ts (+ .spec.ts)      # moved from apps/web (+ title?, changedAt?)
    ├── sync.schemas.ts (+ .spec.ts)             # changeSchema, pushChangesSchema, pullQuerySchema, syncRecordSchema, push/pull results
    └── index.ts
package.json                                     # build:contracts runs first in lint, typecheck, test, test:e2e, dev:web, dev:api
apps/api/
├── drizzle/0001_sync.sql (+ meta)
├── src/app.setup.ts                             # JSON body limit 512 kB (JSON_BODY_LIMIT); Swagger standardSchemaConverter
├── src/common/openapi/standard-schema.converter.ts   # zod/mini → OpenAPI for Swagger (T407)
├── src/common/openapi/api-responses.decorators.ts    # + ApiDataSchemaResponse(schema), ApiQueryValidationFailed() (pull: 422 alone)
├── src/app.module.ts                            # + SyncModule
├── src/config/{env.schema.ts, app.config.ts}     # + SYNC_PUSHES_PER_MINUTE (T450)
├── src/common/errors/log-safe.error.ts          # an error whose message the filter may log (T451)
├── src/modules/sync/
│   ├── sync.module.ts
│   ├── sync.constants.ts
│   ├── sync.errors.ts
│   ├── sync.schemas.ts                          # re-exports the contracts for @Body/@Query + Swagger
│   ├── sync.tables.ts
│   ├── sync.models.ts                           # Marker, NewVersion, Stored*, ItemRef, Receipt (T402)
│   ├── sync.repository.ts (+ .spec.ts)          # the only Drizzle user; one transaction per push; AccountSyncStore
│   ├── effective-time.ts (+ .spec.ts)           # rebase, floor, then the arrival as a ceiling (ADR-0009, T452)
│   ├── conflict.ts (+ .spec.ts)                 # decide(current, markers, change) → outcome
│   ├── sync.service.ts (+ .spec.ts)             # push, pull, caps, quota, receipts, sweep
│   ├── sync-push-limiter.ts (+ .spec.ts)        # per-account pushes per sliding minute (T450)
│   ├── sync.controller.ts
│   ├── views/{push-result.view.ts, pull.view.ts}
│   └── index.ts
└── test/
    ├── support/sync-device.ts                   # a scripted device: outbox, cursor, skewed FakeClock
    ├── support/sync-changes.ts                  # wire change and push-body builders (At: madeAt, baseCursor, id)
    ├── sync.e2e-spec.ts
    ├── sync-convergence.e2e-spec.ts             # SC-004
    └── docs.e2e-spec.ts                         # Swagger: the push and pull document the shared schemas and their answers
apps/web/
├── e2e/{sync.e2e-spec.ts, sync-offline.e2e-spec.ts, fixtures/sync-api.ts, fixtures/sync-journeys.ts}   # stateful mock of the two routes (one server, many contexts); journey helpers
├── e2e/live/sync.live-spec.ts                   # two contexts against the real API
├── e2e/perf/{sync.perf-spec.ts, editor-gestures.ts}   # drag and keystrokes while syncing (T428)
└── src/app/
    ├── app.routes.ts                            # parent route: sync's gate first, then history + annotations + sync providers
    ├── app.component.html                       # @defer sync indicator
    ├── core/
    │   ├── auth/sign-out-checks.ts (+ .spec.ts)
    │   ├── auth/device-copy-gate.ts (+ .spec.ts)   # DeviceCopyGate: the history and polygons wait for it (FR-017, T460)
    │   ├── config/sync-config.token.ts
    │   ├── config/annotations-config.token.ts   # maxVertices = MAX_POLYGON_VERTICES (contracts, T400)
    │   ├── lifecycle/{page-return.token.ts, online.token.ts, page-reload.token.ts} (+ .spec.ts)   # PAGE_RETURN, NETWORK_ONLINE, PAGE_RELOAD
    │   ├── lifecycle/page-visible.token.ts (+ .spec.ts)   # PAGE_VISIBLE: only the tab the user sees says a notice (FR-027 with FR-019)
    │   ├── validation/checked.ts (+ .spec.ts)   # hand checks for the initial bundle's two shapes, Zod-like results (T462)
    │   └── storage/browser-storage.ts           # + keys(prefix), changesUnder(prefix): the outbox keys, saved or in memory; trySet (T460)
    ├── features/search/                         # history: remoteApplied, suggestionsToggled, gated cross-tab sync,
    │   ├── index.ts                             #   HISTORY_PROVIDERS, selectAllEntries, selectSuggestionsOpen, HistoryStorage, keepMostRecentlyUsed
    │   ├── history.providers.ts                 #   HISTORY_PROVIDERS (T412)
    │   ├── search.routes.ts                     #   history providers moved out
    │   ├── data/history.schemas.ts              #   re-exports packages/contracts
    │   ├── state/history.{actions,reducer,effects}.ts (+ specs)
    │   └── pages/search/search.page.ts          #   panelToggled → suggestionsToggled
    ├── features/annotations/                    # changedAt, title, at, remoteApplied, gestureChanged, gated sync
    │   ├── index.ts                             #   + annotationsActions, selectPersistable, selectGestureActive, AnnotationsStorage
    │   ├── data/{annotation.models.ts, annotations.schemas.ts}   # schemas re-export packages/contracts (+ MIN_POLYGON_VERTICES)
    │   ├── data/image-title.ts (+ .spec.ts)     #   toImageTitle: trimmed, cut to 500 (T410)
    │   ├── state/annotations.{actions,reducer,selectors,effects}.ts (+ specs)
    │   └── components/{polygon-canvas, polygon-editor-dialog}/…   # interactionChanged output, at on gestures
    ├── features/account/state/account.{actions,reducer,effects}.ts   # deleted-here keeps `way` (T426); signOut asks SignOutChecks, signOutCancelled (T427)
    └── features/sync/
        ├── data/
        │   ├── sync.models.ts                   # SyncPhase, SyncFailure, SyncError, SyncMeta, OutboxEntry, LocalChange, CombineSummary
        │   ├── sync.schemas.ts                  # re-exports the wire schemas of packages/contracts; { data } envelopes
        │   ├── sync.api.ts (+ .spec.ts)         # SyncApi: push(), pull() — validated (FR-026), 30 s timeout
        │   ├── sync-errors.ts (+ .spec.ts)      # AppError → SyncError (offline | cursor-ahead | failed: SyncFailure), isRetryable
        │   ├── sync-storage.ts (+ .spec.ts)     # SyncStorage: loadMeta/saveMeta/replaceMeta/removeMeta, stage(staged), putEntry/loadOutbox/removeEntries/clearOutbox, metaChanges
        │   ├── diff.ts (+ .spec.ts)             # diffSnapshots, toPhraseRecord/toImageRecord/toPolygonRecord
        │   ├── item-keys.ts (+ .spec.ts)        # itemKeyOfChange, itemKeyOfRecord — one key per item (ADR-0009)
        │   ├── apply-remote.ts (+ .spec.ts)     # applyRemote → RemoteApplication
        │   ├── combine.ts (+ .spec.ts)
        │   ├── backoff.ts (+ .spec.ts)          # backoff(attempt, config): 5 s, 10 s, 20 s … 5 min; SyncAttempts
        │   ├── outbox.ts (+ .spec.ts)           # outboxCount, nextBatch, pendingItemKeys, toOutboxEntries (T422), refusedEntries (T505)
        │   ├── sync-clock.ts (+ .spec.ts)       # SyncClock (never the same ms twice), ChangeIds (always a UUID)
        │   ├── device-copy.ts (+ .spec.ts)      # SyncDeviceCopy: finishCombine, remove, release (T423); hide, unhide, finishHide (T460)
        │   └── sync-leader.ts (+ .spec.ts)      # SyncLeader.isLeader$ — Web Locks, fallback: every tab
        ├── data/sync-messages.ts                # SYNC_MESSAGES: every word of the sync state
        ├── state/sync.{actions,reducer,selectors,effects}.ts (+ specs)
        ├── state/sync-notices.ts                # SyncNotices: the lazily loaded snack bar (T423)
        ├── components/
        │   ├── sync-indicator/sync-indicator.component.{ts,html} (+ .spec.ts)
        │   └── sync-dialogs.ts                  # sign-out warning, other account — LazyDialog.confirm with labels (perf item 4)
        └── index.ts                             # SYNC_PROVIDERS, SyncIndicatorComponent
apps/web/eslint.config.mjs                       # + features/sync zone (may import search, annotations, account index);
                                                 #   @nasa-search/contracts only in features/*/data/*.schemas.ts and core/config
docs/specs/auth/accounts/privacy-policy.md       # image titles and frames, server times (T431)
```

## Configuration

| Variable                 | App | Description                                                                                                                                | Required | Default |
| ------------------------ | --- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------- |
| `SYNC_PUSHES_PER_MINUTE` | api | pushes one account may make in a sliding minute; the next answers `429 sync.too-many-pushes` (security review of the API half, 2026-12-04) | no       | `60`    |
| —                        | api | otherwise none new: limits are product rules (constants); the database and cookie come from `auth/accounts`                                | —        | —       |
| —                        | web | none new: `SYNC_CONFIG` (above) and `ACCOUNT_API_BASE_URL` (auth web half)                                                                 | —        | —       |

The API's JSON body limit becomes 512 kB for every route (a constant in
`app.setup.ts`); the auth routes' bodies stay small by their schemas.

## Edge cases & security

- **Ownership (FR-004, SC-007).** Every query filters by the session's
  account; primary keys include `account_id`, so two accounts with the
  same polygon id or phrase never touch each other's rows. Nothing in a
  body names an account.
- **Repeats and races (FR-015, FR-019).** A lost response → the same
  change id again → the receipt answers. Two tabs without Web Locks push
  the same entry → one apply, one receipt answer. Two batches of one
  account at once → SQLite serialises the transactions (ADR-0006).
- **Clocks (FR-014).** A device an hour off: its offset cancels in
  `effectiveAt`. A clock corrected while offline shifts the changes made
  before the correction (ADR-0009, accepted). `madeAt` after `sentAt`
  or in the future → capped at `receivedAt`.
- **Removal versus later arrival (FR-012).** Tombstones and range markers
  are kept for the account's life (ADR-0009); a change older than either
  is `superseded` and its device receives the tombstone.
- **Quota (FR-027).** Only a change that would annotate a 501st image is
  answered `over-quota`; its entry is marked `held` and stays in the
  outbox (a later change of the same polygon replaces it, as any newer
  entry does), and the `quota` of every pull or push response releases
  the held entries as soon as the count is below 500.
- **A change the account refuses (FR-015, FR-026, T505).** A `422` on a
  push takes the changes it names off the outbox with the "refused"
  notice; the rest is sent. One that names none drops nothing and stops
  sync with "reload" (T507). The typical case
  is a clock set back by more than a day while changes waited (§ Wire
  schemas, T504).
- **Unreadable account data (FR-026, Edge Cases).** A page whose own
  fields fail, or `dataVersion` above the client's → nothing of that page
  is applied, the cursor does not move, the device keeps its copy,
  `failed: unreadable` / `reload-required`. A record that fails the client
  schema is skipped and logged, the rest of its page applied (T494). `409
sync.client-outdated` → the same. Tier 1 data written by an older app
  version (no `changedAt`, no `title`) is upgraded on load.
- **Server down for hours (Edge Cases, FR-016).** `failed: unavailable`
  with the last success time; retries at most every 5 min. FR-015's
  "within 10 s of becoming reachable" is met for the device's own
  reconnection (`online` event, retries at once); a server that comes back
  while the device stays online is noticed on the next retry, page return
  or own change.
- **Large first sync (Edge Cases).** Pulls of 500 records per page and
  pushes of 100 changes per request; the state is `sending` and the app
  stays usable — no request blocks rendering. A device holding more than
  `localStorage` can (`staged` too big) → `combineFailed`, the anonymous
  copy untouched, the user told; retried on the next sign-in.
- **Deep-linked `/account` and a tab closed right after sign-out.** The
  parent route makes sync run on every page; if the tab closes between
  the sign-out answer and the removal, the next start sees `none` with an
  owner and hides the copy (FR-017's rule) — a different account signing
  in still never receives it (FR-018).
- **Account deleted elsewhere while offline (FR-024).** The first sync
  request answers `401 auth.account-deleted`; the session interceptor
  reports it, the account state becomes `account-deleted`, `reconcile`
  discards and removes.
- **Combine and the history cap (Edge Cases).** Above 100 phrases the
  least recently used go, as `search/query-history` FR-004 does.
- **Server-side caps after concurrent adds** — the account never holds
  more than 100 phrases or 20 polygons on an image (FR-026); the least
  recently changed go, and the device whose push caused a polygon trim
  names the image («Open questions» 2, owner 2026-12-04).
- **Abuse.** Bodies ≤ 512 kB, ≤ 100 changes; each change writes O(1) rows
  except the two clears (bounded by 100 phrases / 20 polygons); no route
  enumerates other accounts. _(Changed 2026-12-04, security review.)_ The
  quota bounds live rows only — tombstones stay for the account's life,
  receipts for 90 days — so pushes are limited per account:
  `SyncPushLimiter` (`modules/sync/sync-push-limiter.ts`) counts them in a
  sliding minute, in process memory like the auth attempt limits (a
  restart forgets it), and the service refuses the one over
  `SYNC_PUSHES_PER_MINUTE` (60) with `429 sync.too-many-pushes`,
  `Retry-After` and `details.retryAfterSeconds`, before the data version
  and the transaction. Pulls are not limited. The web maps it to
  `failed: unavailable` — retried by the back-off, never a user action —
  and waits at least `Retry-After`.
- **Logged** (Nest `Logger`): per push the account id, counts per outcome
  and `seq` range; per pull the account id and record count; refused
  versions; sweeps. **Never logged or returned:** phrases, titles,
  vertices, change payloads, cookies — the user's data is not log
  material (privacy policy).
- **Web.** The outbox and meta hold the user's data already in
  `localStorage`; no token is stored (ADR-0007). Titles and phrases are
  interpolated, never `innerHTML`.

## Verification

| FR / SC                | Unit                                                                                                                                                                                                  | e2e                                                                                                                                                                                                                    |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR-001, SC-006         | `sync.effects.spec` — `track` records nothing without an owner                                                                                                                                        | web: signed-out run of the tier 1 journeys, zero requests to `/api/v1/sync` (route counter)                                                                                                                            |
| FR-002, FR-003         | —                                                                                                                                                                                                     | api: push and pull of every kind; live: two contexts (User Story 1)                                                                                                                                                    |
| FR-004, SC-007         | `sync.repository.spec` — every query scoped                                                                                                                                                           | api: account B never reads or changes A's records (same polygon id, same phrase); 401 ×3 per route                                                                                                                     |
| FR-005–FR-007, SC-002  | `combine.spec` — sums, earliest/latest, 100 cap, union, same id once, 20 cap by `changedAt`, order, summary with titles; `sync.effects.spec` — staged combine survives a reload without summing twice | web: User Story 3 scenarios 1–4 against the mock                                                                                                                                                                       |
| FR-008                 | `diff.spec` — every tier 1 action → its change; `hydrated`/`remoteApplied` → none; marble: sent within 1 s                                                                                            | —                                                                                                                                                                                                                      |
| FR-009, SC-001         | marbles: pull on start, return, online, after push                                                                                                                                                    | web: second page shows a change within 5 s of returning to the foreground                                                                                                                                              |
| FR-010                 | `sync.effects.spec` — inbox held while busy, applied after; gesture end order; tier 1 `sync` effects gated                                                                                            | web: a remote change during a drag lands after pointer-up                                                                                                                                                              |
| FR-011, FR-012, FR-014 | `effective-time.spec`, `conflict.spec` — ADR-0009 «Who wins», markers, ties, skew                                                                                                                     | api: User Story 5 scenarios 1–4 with skewed `FakeClock`s                                                                                                                                                               |
| SC-004                 | —                                                                                                                                                                                                     | api `sync-convergence.e2e-spec` — 200 seeded random changes, removals and conflicts on three devices skewed −60/0/+45 min; identical data, no resurrection without a newer use                                         |
| FR-013, SC-005         | existing `suggest.spec` benchmark and editor perf test re-run with sync active                                                                                                                        | web perf (`e2e/perf/sync.perf-spec.ts`): drag p95 and keystroke time signed in with the outbox filling, beside the signed-out baseline                                                                                 |
| FR-015, SC-003         | `sync-storage.spec` — entries survive a reload; `sync.effects.spec` — ack deletes, failure keeps, a 422 drops the changes it names (T505)                                                             | web: offline, 20 changes, reload, online → 20 changes received once, within 10 s; api: repeated ids answered from receipts; web: a change refused after a clock set back is told and dropped, later ones arrive (T505) |
| FR-016                 | `backoff.spec` — 5, 10, 20 … 300 s; marbles: reset on success; effects: 5, 10, 20, 40, 80, 160, 300 s with push and pull both failing (T471)                                                          | —                                                                                                                                                                                                                      |
| FR-017                 | `sync.effects.spec` — `session-expired` keeps outbox; same account → push                                                                                                                             | web: expire the session in the mock, sign in, changes arrive                                                                                                                                                           |
| FR-018                 | `sync.effects.spec` — other account → dialog → remove / cancel                                                                                                                                        | web: sign in as B over A's copy                                                                                                                                                                                        |
| FR-019                 | `sync-leader.spec`; `sync.effects.spec` — follower pushes nothing                                                                                                                                     | web: two pages of one context, one request per change, same indicator                                                                                                                                                  |
| FR-020, SC-008         | `sync.reducer.spec`, `sync.selectors.spec` — every phase and its action, a pull never says sending after a failed push (T502, T505); `sync-indicator.component.spec`                                  | web: offline → "waiting" within 1 s, online → "up to date"                                                                                                                                                             |
| FR-021, FR-022, SC-010 | `sync.effects.spec` — removal, warning default "Wait"                                                                                                                                                 | web: sign out with waiting changes, then without; storage empty                                                                                                                                                        |
| FR-023, SC-009         | —                                                                                                                                                                                                     | api: after `DELETE /accounts/me` every sync table holds no row of the account                                                                                                                                          |
| FR-024                 | `sync.effects.spec` — `account-deleted` discards and removes, notice                                                                                                                                  | web: mock answers `account-deleted`                                                                                                                                                                                    |
| FR-025                 | `sync.service.spec` — the sweep touches receipts only                                                                                                                                                 | —                                                                                                                                                                                                                      |
| FR-026                 | contracts `sync.schemas.spec` — limits, `readPullRecords`; `sync.api.spec` — invalid record skipped, invalid page → `unreadable`; tier 1 storage specs — old data upgraded                            | api: 422 with `details`, 409 ×3                                                                                                                                                                                        |
| FR-027                 | `sync.service.spec` — 501st image held, released; `sync.effects.spec` — `held`, notice once                                                                                                           | api: 500 images then one more                                                                                                                                                                                          |

QA: `/qa docs/specs/sync/user-data/spec.md` with both apps running.

## Open questions

Both resolved by the owner on 2026-12-04 (`HANDOFF.md` → Decisions,
2026-12-04, "sync plan open questions 1–2"); the plan above already
follows the chosen options.

1. **Where the shared shapes live** — _resolved 2026-12-04, A_. Owner:
   "The packages/contracts package". The wire schemas reuse
   the tier 1 persisted shapes, and `HANDOFF.md` deferred
   `packages/contracts` to tier 2. **A:** a `packages/contracts`
   workspace package (Zod `zod/mini`, no Angular or Nest) holding the
   history and annotations entry schemas — moved from `apps/web`, which
   re-exports them — and the sync wire schemas; both apps depend on it.
   **B:** no package — `apps/api` keeps its own Zod copies and a shared
   set of JSON fixtures is validated by tests on both sides. **C:**
   `apps/web` imports the API's schemas through a TypeScript path alias.
   **Recommendation A** — one definition cannot drift; B catches drift
   only where a fixture exists, C couples the web build to Nest's.
2. **Too many polygons after concurrent adds** — _resolved 2026-12-04,
   B_. Owner: "20 most recent + a message". Two
   devices, each with 19 polygons on an image, each add one while
   offline; the account would hold 21. **A:** the account keeps the 20
   most recently changed (FR-006's rule); the others disappear
   everywhere, silently, as the history drops its least recently used
   phrase. **B:** A, and the device whose push caused it says "<title>
   kept its 20 most recently changed polygons". **C:** the polygon that
   arrives last is refused; its device removes it and says so.
   **Recommendation B** — the same predictable rule as at sign-in, and a
   polygon never vanishes without a word on the device that caused it.

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0009](../../../adr/0009-per-item-sync-with-server-rebased-change-times.md)
  (protocol), [ADR-0006](../../../adr/0006-sqlite-through-drizzle-on-better-sqlite3.md)
  (storage), [ADR-0007](../../../adr/0007-opaque-session-cookie-over-jwt.md)
  (session), [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md) (state)
- Upstream: [`auth/accounts` plan](../../auth/accounts/plan.md),
  [`search/query-history` plan](../../search/query-history/plan.md),
  [`annotations/polygon-editor` plan](../../annotations/polygon-editor/plan.md)
