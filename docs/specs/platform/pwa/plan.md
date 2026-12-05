---
spec: ./spec.md
tasks: ./tasks.md
status: Draft
owner: '@reddnick'
created: 2026-12-05
updated: 2026-12-05
related-adrs: [ADR-0002, ADR-0003]
---

# Plan: PWA

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Open questions for the owner

Four choices this plan cannot make alone. The sections below follow the
**recommended** option of each and mark the places that change with
`[OWNER: Qn]`. Once the owner answers, the answer goes to `HANDOFF.md` →
Decisions and Q1, Q2 and Q4 each get an ADR (tasks T600–T602).

- **Q1 — Service worker.** Which code serves the app from the device and
  runs the update flow (FR-001, FR-002, FR-013–FR-016).
  - **A (recommended): the Angular service worker** (`@angular/service-worker`
    22.3.2, not installed yet). First-party, no build step of our own:
    `ng build` writes `ngsw.json` with content hashes, and the worker keeps
    the old version's files for tabs still running it. It has no setting
    for two gaps: (1) the worker gives every **new** tab the newest
    downloaded version (`assignVersion` in `ngsw-worker.js` 22.3.2), so a
    second tab opened while an old one is open starts on the new version
    without a click, and the old tab then switches when its action ends
    (FR-016). In that one case opening a tab acts as "Reload", against the
    letter of FR-014. (2) On each navigation the worker checks for a new
    version itself; offline that check fails on the device, and nothing
    leaves it (FR-013 asks for no check at all).
  - **B: our own worker**, written in TypeScript and bundled by a short
    script after `ng build`, with its own list of files to cache. The
    browser's own worker lifecycle meets FR-014 exactly: a new version
    waits until every tab is closed or "Reload" is clicked, and new tabs
    stay on the running version. Its fetch handler could also serve saved
    images to `<img>` directly. Cost: we own the file list, version
    clean-up and their tests.
  - **C: Workbox** (`injectManifest`): like B, but the library does the
    caching and routing. Three new packages and a step after the build,
    and the library's upkeep has slowed since 2024.
- **Q2 — NASA images cannot reliably be stored.** The spec's Assumptions
  require storing images with CORS access. Measured on 2026-12-05: 8 of 26
  asset URLs (thumb, small and medium of 12 "moon" results) answered with
  `Access-Control-Allow-Origin`, and the rest did not. CloudFront caches
  the answer without `Vary: Origin`, so the header depends on whichever
  request filled the edge cache, and a query string does not change the
  cache key. `HANDOFF.md` → Environment traps already records "no CORS on
  assets" (ADR-0003). Without CORS, an image is opaque: its size is hidden,
  and browsers count each one as about 7 MB of quota.
  - **A (recommended): a same-origin image proxy in the API**, used **only
    to save** an image (`GET /api/v1/image-assets/:nasaId/:fileName`,
    allow-listed to `images-assets.nasa.gov`). Online display stays as it
    is. FR-006, FR-011, FR-026 and SC-004/SC-005 hold in full. This
    reverses the spec's Out of Scope line "Changing how the image library
    is reached (an image proxy is a separate extra)" **for saving only**,
    so the spec must change. A saved image is downloaded twice (once to
    show it, once to save it). Saving works only where the API runs.
  - **B: save only what arrives with CORS.** Anything else is handled as
    "the browser refused to save" (FR-027). Offline, about two thirds of
    images then show "needs a connection". FR-006, FR-011, SC-004 and
    SC-005 must be relaxed to "where the library allows it".
  - **C: store opaque responses**, served by our own worker (needs Q1 B or
    C). The spec's own Assumption rules this out: sizes cannot be measured,
    so FR-026 cannot be enforced, and the padding fills the quota after
    about 7 images.
  - **D: no image saving** — only results and history work offline. FR-006,
    FR-011, FR-012 and FR-028 are dropped from the spec.
- **Q3 — Thumbnails of rows never shown.** FR-011 saves "the thumbnails of
  the rows of saved results" (50 per phrase), while Out of Scope excludes
  "downloading content the user has not seen". The virtual list shows only
  the rows on screen.
  - **A (recommended): save a thumbnail only once it has been on screen.**
    Offline, rows never scrolled to show the "needs a connection"
    placeholder (FR-012).
  - **B: save all 50 thumbnails** when the first batch is saved (up to
    1 000 downloads for 20 phrases, about 30 MB of the 50 MB).
- **Q4 — Where saved content lives.**
  - **A (recommended): IndexedDB through our own small wrapper**
    (`core/offline/offline-db.ts`, about 150 lines), with `fake-indexeddb`
    as a dev dependency for unit tests. There is no runtime dependency, and
    IndexedDB's quota is separate from `localStorage`, where history,
    polygons and the outbox live (FR-027).
  - **B: IndexedDB through `idb`** (about 1 kB of runtime code, promise
    API), plus `fake-indexeddb` for tests.
  - **C: Cache Storage for the bodies and a `localStorage` index.** No new
    package, but two stores have to be kept consistent across tabs, and the
    index competes with the user's own data for the 5 MB `localStorage`
    quota (against FR-027).

## Summary

The PWA is a set of web-only changes plus one API route `[OWNER: Q2]`;
nothing in the tier 1 or tier 2 behaviour changes while the device is
online (FR-010).

- **The app on the device** (FR-001–FR-004, FR-020): the Angular service
  worker `[OWNER: Q1]` prefetches every built file, including every lazy
  chunk, and serves navigations from `index.html`. It caches no data and
  no API response (no `dataGroups`). It registers only after the search
  page is usable and no search is in flight. There is no web app manifest,
  so no browser offers installation (spec Out of Scope).
- **Saved content** (FR-007, FR-008, FR-011, FR-017, FR-026–FR-028): a new
  domain-free `core/offline/` holds the Offline Store in IndexedDB
  `[OWNER: Q4]`, with byte accounting, least-recently-used eviction and
  images with polygons last. Search saves the first batches and their
  thumbnails `[OWNER: Q3]` and prunes them to the 20 most recently used
  history phrases. Annotations saves the viewer's image (through the proxy
  `[OWNER: Q2]`) and marks images with polygons.
- **Offline behaviour** (FR-005, FR-006, FR-009, FR-012, FR-019, FR-022):
  search reads saved results while the device reports itself offline, with
  a new `offline` state and a `needs-connection` tail. Rows and the viewer
  show saved images through object URLs. A plain `<img [src]>` is needed
  for those, because `NgOptimizedImage` throws NG02952 on `blob:` URLs. The
  retry interceptor never retries while offline. A new `features/platform`
  domain shows the offline indicator when sync does not already show it.
- **Updates** (FR-013–FR-016, FR-018): `features/platform` wraps `SwUpdate`.
  It checks on open and hourly while online, shows the "New version —
  Reload" notice and records a dismissal per version. Tabs coordinate over
  a `BroadcastChannel` and wait for the busy gate (gesture, suggestions
  open, account form pending, sync inbox waiting) before they reload. A tab
  that sees a newer build freezes its `localStorage` writes. The build id
  is shown in the footer.
- **Accounts offline** (FR-022–FR-025, FR-030): sign-out while the device
  is offline is completed locally, and a pending server sign-out is
  persisted and sent before any other account request. Every sign-out or
  account removal empties the Offline Store. Nothing ever runs in the
  background: there is no Background Sync and no push.
- **Never** (FR-029): `navigator.storage.persist()` is banned by an ESLint
  rule.

| FR             | Section                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- |
| FR-001, FR-002 | Web › Service worker                                                                                |
| FR-003         | Web › Service worker › Registration                                                                 |
| FR-004         | Web › Service worker (no data groups); Edge cases                                                   |
| FR-005         | Web › Search (history unchanged); Verification                                                      |
| FR-006         | Web › Annotations; Verification                                                                     |
| FR-007, FR-008 | Data model › Offline Store; Web › Search › Saved results                                            |
| FR-009, FR-010 | Web › Search › Offline search                                                                       |
| FR-011         | Web › Search › Thumbnails; Web › Annotations; API contract `[OWNER: Q2]`                            |
| FR-012         | Web › Search › Thumbnails; Web › Annotations; Web › Core › Retry                                    |
| FR-013–FR-016  | Web › Platform › Updates                                                                            |
| FR-017         | Data model › Offline Store (versioning); Edge cases                                                 |
| FR-018         | Data model › Build id; Web › Platform › Components                                                  |
| FR-019         | Web › Platform › Connection                                                                         |
| FR-020         | Web › Service worker (feature detection, no manifest); Verification (browser matrix)                |
| FR-022         | Web › Account; Web › Sync                                                                           |
| FR-023         | Web › Service worker (no data groups); Data model (only NASA content stored); Verification (SC-010) |
| FR-024         | Data model › Device keys; Web › Account                                                             |
| FR-025         | Web › Platform › Clearing                                                                           |
| FR-026–FR-028  | Data model › Offline Store; Web › Core › Offline Store                                              |
| FR-029         | Web › Core › Lint rule                                                                              |
| FR-030         | Web › Service worker (no background sync); Verification                                             |

## Data model

### Offline Store — IndexedDB `nasa-search-offline`, version 1 `[OWNER: Q4]`

There are two object stores: metadata kept apart from bodies, so a budget
scan never reads a blob.

**`entries`** (key path `key`; index `byLastUsed` on `lastUsedAt`):

| Field         | Type                                  | Constraints                                                                           | FR             |
| ------------- | ------------------------------------- | ------------------------------------------------------------------------------------- | -------------- |
| `key`         | `string`                              | `results:<normalised phrase>` · `thumbnail:<asset url>` · `image:<result id>`         | FR-007, FR-011 |
| `kind`        | `'results' \| 'thumbnail' \| 'image'` | —                                                                                     | FR-028         |
| `bytes`       | `number`                              | `Blob.size`, or the UTF-8 length of the results JSON                                  | FR-026         |
| `savedAt`     | `number` (epoch ms)                   | results: the batch's fetch time (the response's `Date` header, else the receive time) | FR-007, FR-008 |
| `lastUsedAt`  | `number`                              | set on save, on offline read and on online display of the same item                   | FR-026, FR-028 |
| `hasPolygons` | `boolean`                             | images only; kept in step with the annotations store                                  | FR-028         |
| `thumbnails`  | `readonly string[]`                   | results only: the thumbnail URLs of its rows (what keeps a thumbnail alive)           | FR-011         |
| `url`         | `string`                              | images and thumbnails: the asset URL it came from                                     | FR-011         |

**`payloads`** (out-of-line key = the entry's `key`): a `Blob` for images
and thumbnails. For results it is a JSON string `{ phrase, total, results }`
in the `SearchBatch` shape (first batch only, `batchSize` 50), validated
with Zod on every read (`savedResultsSchema` in
`features/search/data/saved-results.schemas.ts`). An unreadable payload is
removed, never shown (FR-017).

**Budget** (FR-026–FR-028): every `put` runs in one `readwrite`
transaction over both stores. It sums `bytes` over `entries` (at most about
1 100 rows of metadata). While the sum plus the new item is above
`limitBytes`, it removes entries in this order: first `results`,
`thumbnail` and `image` entries with `hasPolygons === false`, by
`lastUsedAt` ascending; then images with polygons, by `lastUsedAt`. Each
removed `results` entry also removes the thumbnails no other `results`
entry still lists. An item larger than the limit on its own is not saved.
A `QuotaExceededError`, or any IndexedDB failure, aborts the transaction:
the item is simply not saved, and the failure is logged once per session
(FR-027).

**Versioning** (FR-017, FR-016): the database version changes with the
stored shape. `onupgradeneeded` deletes the stores a version cannot read
(saved content is rebuilt; user data does not live here). Every
connection closes itself on `versionchange`, so an old tab never blocks a
new version's upgrade. The old tab's store then answers "not saved" until
the tab switches.

**What never enters it** (FR-023, FR-027): anything from `/api` (account,
session, sync), history, polygons, the outbox. It holds NASA search
batches and NASA images only.

### Device keys (`localStorage` through `BrowserStorage`)

| Key                                       | Value                                       | FR     |
| ----------------------------------------- | ------------------------------------------- | ------ |
| `nasa-search.app.newest-build`            | `{ id, builtAt }` of the newest build run   | FR-016 |
| `nasa-search.app.dismissed-version`       | the ngsw version hash whose notice was shut | FR-014 |
| `nasa-search.account.pending-sign-out.v1` | `{ at }` — a server sign-out still owed     | FR-024 |

The existing keys (`nasa-search.history.v1`, `nasa-search.annotations.v1`,
`nasa-search.sync.v1` and its outbox) are untouched (FR-017, FR-027).

### Build id (FR-018, FR-016)

`APP_BUILD` = `{ id: '<git short sha>', builtAt: '<ISO time>' }`. It is
injected at build time by `apps/web/scripts/build.mjs`, which runs
`ng build --define`. The `typeof APP_BUILD === 'undefined'` fallback
(`{ id: 'dev', builtAt: '1970-01-01T00:00:00Z' }`) covers `ng serve` and
`ng test`. Exposed as the `APP_VERSION` token
(`core/config/app-version.token.ts`). Builds are ordered by `builtAt`.

## API contract

`[OWNER: Q2]` — **only with option A.** It adds no other route. The existing
`DELETE /api/v1/sessions/current` serves FR-024 unchanged, and `/api`
already answers `Cache-Control: no-store` (auth/accounts plan, `app.setup`),
which backs FR-023.

### `GET /api/v1/image-assets/:nasaId/:fileName` — FR-011, FR-006

**Auth:** none — public content. The global throttler applies.

**Params** (`imageAssetParamsSchema` in `modules/image-assets/image-assets.schemas.ts`):

| Field      | Type     | Required | Validation                                                                     |
| ---------- | -------- | -------- | ------------------------------------------------------------------------------ |
| `nasaId`   | `string` | yes      | 1–200 chars, no `/`, no `..`                                                   |
| `fileName` | `string` | yes      | `^[^/]+~(thumb\|small\|medium\|large\|orig)\.(jpe?g\|png\|gif)$`i, ≤ 250 chars |

The service fetches exactly
`https://images-assets.nasa.gov/image/<nasaId>/<fileName>` (both
URI-encoded), with `redirect: 'error'`, no cookies and
`AbortSignal.timeout(IMAGE_PROXY_TIMEOUT_MS)`. It streams the body through
and stops at `IMAGE_PROXY_MAX_BYTES`.

**Response `200`:** the image bytes, not the JSON envelope — the one binary
route. Headers: the upstream `Content-Type` (must be `image/*`),
`Content-Length`, `Cache-Control: public, max-age=86400`,
`Cross-Origin-Resource-Policy: same-origin`.

**Errors** (JSON envelope):

| Status | Code                    | When                                                   |
| ------ | ----------------------- | ------------------------------------------------------ |
| 422    | `validation.failed`     | params fail the schema                                 |
| 404    | `image-asset.not-found` | upstream 403 or 404 (S3 answers 403 for a missing key) |
| 413    | `image-asset.too-large` | upstream body over `IMAGE_PROXY_MAX_BYTES`             |
| 502    | `image-asset.upstream`  | upstream 5xx, a non-image type, or a redirect          |
| 504    | `image-asset.timeout`   | no complete answer within the timeout                  |

## Web

No new route: every page stays under the lazy parent of `app.routes.ts`,
which gains `...platform.PLATFORM_PROVIDERS` after `SYNC_PROVIDERS`.

### Service worker — FR-001, FR-002, FR-004, FR-020, FR-023, FR-030 `[OWNER: Q1]`

- `pnpm --filter web add @angular/service-worker@22.3.2`. The
  `angular.json` production configuration gets
  `"serviceWorker": "ngsw-config.json"`. Development and `ng test` have no
  worker (`enabled: !isDevMode()`).
- `apps/web/ngsw-config.json`: one asset group `app`, with `installMode`
  and `updateMode` `prefetch`, `/index.html`, `/favicon.ico`, `/*.css`,
  `/*.js` and `/media/**`. Every lazy chunk is included, so each screen is
  on the device after one complete visit (FR-002). `navigationUrls`:
  `/**` minus `/api/**`, files with an extension, and `__` paths.
  `navigationRequestStrategy: 'performance'` means a navigation never
  waits for the network (FR-001, SC-001). There are **no `dataGroups`**:
  the worker passes NASA and `/api` requests straight to the network and
  stores none of them (FR-004, FR-010, FR-023).
- There is no `manifest.webmanifest` and no install prompt handling (spec
  Out of Scope). Without a manifest, browsers offer no install.
- `SwUpdate.isEnabled === false` (a browser without service workers, or a
  private mode that blocks them): nothing about updates or offline start
  is shown, and online behaviour is unchanged (Edge Cases; FR-020).
- No Background Sync, Periodic Sync or push registration anywhere
  (FR-030). The ngsw push support stays unused.

#### Registration — FR-003

`app.config.ts`: `provideServiceWorker('ngsw-worker.js')`, followed by
`{ provide: SwRegistrationOptions, useFactory }` (the documented
override). That gives `enabled: !isDevMode()` and a `registrationStrategy`
returning `inject(SwRegistrationGate).opened$`.
`core/pwa/sw-registration-gate.ts` is a one-shot gate that the platform
effect `openRegistrationGate` opens only once all three of these hold:
the search page has rendered, the window `load` has fired, and no first
batch is `loading`. The effect then waits one `requestIdleCallback`
(timeout 5 s). The prefetch of the whole app therefore never competes with
the first search (SC-002).

### Core

- **Offline Store** (`core/offline/`, FR-026–FR-028, FR-017) `[OWNER: Q4]`:
  - `offline-db.ts` — `OfflineDb`: opens the database through
    `inject(DOCUMENT).defaultView.indexedDB`, runs upgrades, closes on
    `versionchange` and wraps requests in promises. Without IndexedDB, or
    when it refuses to open, every call resolves to "nothing saved"
    (logged once).
  - `offline-store.ts` — `OfflineStore`: `put(entry, payload)` (budget
    above), `read(key)` (touches `lastUsedAt`), `remove(keys)`,
    `keepResults(phrases)` (FR-008: removes `results:*` not listed or
    older than `resultsMaxAgeMs`, then orphan thumbnails),
    `setPolygons(resultIds)` (FR-028), `clear()` (FR-025). No method
    throws: failures resolve to `false` / `null`.
  - `offline-images.ts` — `OfflineImages`: `save(kind, key, assetUrl)`
    downloads through the proxy `[OWNER: Q2]` and `put`s the blob.
    `source(key)` returns an object URL for the session, created once and
    revoked when the entry goes or on `clear()`.
  - `offline.models.ts` — `OfflineEntry`, `OfflineKind`.
- **Config** — `core/config/offline-config.token.ts`, `OFFLINE_CONFIG`:
  `limitBytes` 50 MB, `resultsKept` 20, `resultsMaxAgeMs` 7 days,
  `imageProxyBase` `/api/v1/image-assets`. Tests shrink the limit (User
  Story 6, Independent Test).
- **Connection** — `core/lifecycle/online.token.ts` gains
  `NETWORK_ONLINE_NOW: () => boolean` (`navigator.onLine`; no window means
  online), for the checks that need the value now.
- **Retry** (FR-012, FR-009) — `retry.interceptor.ts` rethrows at once,
  without waiting, when `NETWORK_ONLINE_NOW()` is `false`.
- **Freeze** (FR-016) — `BrowserStorage.freeze()`: from then on `set`,
  `trySet` and `remove` keep values in memory only and return `false`. It
  is called only by the platform effect that sees a newer build.
- **Lint rule** (FR-029) — `eslint.config.mjs`: `no-restricted-syntax` on
  `CallExpression[callee.property.name='persist']`, with the message
  "FR-029: never ask the browser to persist storage". It also gets the
  `features/platform` zone in `import-x/no-restricted-paths`, which may
  import `account`, `search`, `annotations` and `sync` through their
  `index.ts` only.

### Search — FR-005, FR-007–FR-012

#### Saved results — FR-007, FR-008

- `data/saved-results.ts` — `SavedResults` (domain wrapper over
  `OfflineStore`): `save(batch, fetchedAt)`, `read(phrase)` (`null` when
  missing, unreadable or older than 7 days; an expired entry is removed),
  `keepOnly(phrases)`.
- `NasaImagesApi.search` returns `fetchedAt` from the response `Date`
  header. A batch served from the 5-minute memory cache carries its
  original time, because the cached `HttpResponse` keeps its headers.
- Effects (`search.effects.ts`):
  - `saveFirstBatch` — `batchLoaded` with `page === 1` and not from
    storage → `SavedResults.save`. Fire and forget; failures are logged
    once (FR-027).
  - `pruneSavedResults` — `selectStoredEntries` (history) changes,
    `debounceTime(500)` → the 20 phrases with the newest `lastUsedAt` →
    `keepOnly`. This also runs once at start, so 7-day expiry applies
    without a search (FR-008).

#### Offline search — FR-009, FR-010

- `loadFirstPage` branches on `NETWORK_ONLINE_NOW()` when
  `searchRequested` arrives. **Online:** exactly as today, the network plus
  the memory cache (FR-010); saved results are never read. **Offline:**
  `SavedResults.read(phrase)` → `savedBatchLoaded({ batch, savedAt })` or
  `savedBatchMissing({ phrase })`. No request is made and nothing is
  retried.
- State (`search.reducer.ts`):

```ts
export type Tail =
    | { readonly kind: 'idle' }
    | { readonly kind: 'loading' }
    | { readonly kind: 'error'; readonly error: AppError }
    | { readonly kind: 'end' }
    | { readonly kind: 'capped'; readonly shown: number }
    | { readonly kind: 'needs-connection' }; // offline, past the saved first batch

export interface ReadySearchState {
    // …as today, plus:
    /** FR-009: when the shown batch came from saved content; null for a network batch. */
    readonly savedAt: number | null;
    /** Saved thumbnails shown offline: asset URL → object URL of this session. */
    readonly savedThumbnails: Readonly<Record<string, string>>;
}

export type SearchState =
    | …as today
    | { readonly status: 'offline'; readonly phrase: string }; // FR-009: no saved results
```

- `loadMore` with `savedAt !== null` while offline sets the tail to
  `needs-connection` ("More results need a connection") instead of
  `loading`. A new `connectionReturned` action (effect on
  `NETWORK_ONLINE`) turns a `needs-connection` tail back to `idle`, so
  scrolling resumes (spec Edge Cases). Nothing is reloaded (User Story 2,
  scenario 6).
- History: `savedBatchLoaded` counts as a completed search with matches
  (the `remember` effect also listens to it, FR-005). `savedBatchMissing`
  is never remembered (FR-009).
- UI (`search.page.html`): `offline` renders through `app-async-state`'s
  empty slot with "“<phrase>” needs a connection — it has not been saved
  for offline use". A ready list with `savedAt` shows "Saved <relative
  time>" above the rows (FR-009). The `needs-connection` tail is a new
  case in `list-tail`.

#### Thumbnails — FR-011, FR-012 `[OWNER: Q3]`

- `result-row` gains inputs `savedSrc: string | null` and
  `offline: boolean`, and an output `shown` (from `(load)`). It has three
  branches: `savedSrc` → `<img [src]>` (blob — NG02952 rules out `ngSrc`),
  `offline` without one → the existing placeholder with the label "Needs
  a connection", otherwise the existing `ngSrc` image.
- `thumbnailShown({ url })` → effect `saveThumbnail`: online, the URL is
  among a saved first batch's `thumbnails`, not yet saved →
  `OfflineImages.save('thumbnail', …)`. With **Q3 B** the effect instead
  saves every row's thumbnail right after `saveFirstBatch`.
- `savedBatchLoaded` → effect `resolveSavedThumbnails` →
  `savedThumbnailsResolved({ sources })` fills `savedThumbnails`.

### Annotations — FR-006, FR-011, FR-012, FR-028

- `polygon-editor-dialog`: the picture's source is a union selected from
  the store, `{ kind: 'network'; url } | { kind: 'saved'; src } | { kind:
'unavailable' }`. `saved` renders `<img [src]>`, `network` renders
  `ngSrc` as today, and `unavailable` renders the existing error with "This
  image is not available offline" and "Try again" (User Story 2, scenario
  5). Polygons render over every kind, because they use the image's own
  pixels (polygon-editor FR-023).
- Effects (`annotations.effects.ts`):
  - `resolveViewerImage` — the viewer opens while offline →
    `OfflineImages.source('image:<id>')` → `viewerImageResolved`. "Try
    again" while offline re-resolves without a request. Online, it uses
    the network as today.
  - `saveViewerImage` — `imageLoaded({ resultId, url })` (dispatched from
    the existing `(load)`) while online → `OfflineImages.save('image', …)`,
    with `hasPolygons` taken from the store.
  - `markPolygons` — `selectStoredAnnotations` changes →
    `OfflineStore.setPolygons(ids with ≥ 1 polygon)` (FR-028).
- The editor itself is unchanged: it already works from the device
  (FR-006).

### Account — FR-022, FR-024

- `data/pending-sign-out.ts` — `PendingSignOut` over `BrowserStorage`
  (`mark()`, `isOwed()`, `settle()`).
- `signOut` effect: after `SignOutChecks.confirm()` agrees (sync's warning
  about waiting changes), if `NETWORK_ONLINE_NOW()` is `false` it does
  `PendingSignOut.mark()` → `signedOut()` with no request (FR-024). Online,
  it behaves as today, and a failure keeps the device signed in
  (auth/accounts FR-010).
- New effect `settlePendingSignOut` — at start and on every return of the
  connection, if a sign-out is owed: `AccountApi.signOut()`. `204` or `401`
  settles it; anything else keeps it for the next connection. `checkSession`,
  `signIn` and `signUp` wait (`concat`) for it to settle first, so it is
  the first account request from the device (FR-024, spec Edge Cases).
- Offline sign-in and sign-up (FR-022): with `NETWORK_ONLINE_NOW() ===
false`, a submit fails at once with `ACCOUNT_MESSAGES.needsConnection`
  ("Signing in needs a connection." / "Creating an account needs a
  connection.") and makes no request.
- An offline start while signed in: `checkSession` fails at the connection
  → `session: unavailable`, as today. Sync keeps the account's copy and
  shows "Waiting — offline" (sync decision 2026-12-04, "Yes, show it").
  The account menu never shows "signed out" for `unavailable` — this is
  verified, not changed.
- `index.ts` also exports `selectIsSubmitting` (any of sign-in, sign-up,
  password change or deletion `pending`) for FR-015.

### Sync — FR-015, FR-019, FR-022

No behaviour change. `index.ts` also exports `selectInboxWaiting` (remote
records held until the user is idle) and `selectIsIndicatorShown` (sync
shows a state). FR-030 is already met: the outbox is sent only from an
open tab.

### Platform (`features/platform/`, new domain, NgRx — ADR-0002)

#### Connection — FR-019

`connectionChanged({ online })` comes from `NETWORK_ONLINE`.
`offline-indicator` shows "Offline" in the header when the device is
offline and `selectIsIndicatorShown` (sync) is `false`. Signed in, sync's
"Waiting — offline" is the only indicator. Both change on the browser's
`online` / `offline` events (within 1 s).

#### Updates — FR-013, FR-014, FR-015, FR-016

```ts
export type UpdateState =
  | { readonly status: 'current' }
  | { readonly status: 'available'; readonly version: string } // notice shown
  | { readonly status: 'dismissed'; readonly version: string }
  | { readonly status: 'switching'; readonly reason: 'reload' | 'other-tab' | 'unrecoverable' };

export interface PlatformState {
  readonly isSupported: boolean; // SwUpdate.isEnabled
  readonly online: boolean;
  readonly update: UpdateState;
}
```

- `data/app-updates.ts` — `AppUpdates`, the only class that touches
  `SwUpdate`: `ready$` (`VERSION_READY` → `latestVersion.hash`), `failed$`
  (`VERSION_INSTALLATION_FAILED`, logged), `unrecoverable$`, `check()`.
- `data/tab-channel.ts` — `TabChannel` on `BroadcastChannel('nasa-search.app')`,
  with the `nasa-search.app.newest-build` storage key as a fallback when
  no channel exists: `announce(build)`, `requestSwitch()`, `newerBuild$`
  and `switchRequested$`.
- `data/platform-storage.ts` — the dismissed version (read, write,
  `changes()` for other tabs).
- Effects:
  - `checkForUpdates` (FR-013) — once the gate is open: `check()` at
    start, then `interval(60 min)`, both only while `online`. An error is
    logged; a half-downloaded update leaves the old version running (spec
    Edge Cases).
  - `versionReady` (FR-014) — `ready$` → `versionReady({ version })`,
    unless it equals the dismissed version (→ `dismissed`, no notice). The
    worker always reports the newest ready version, so an intermediate
    version is never applied (spec Edge Cases).
  - `dismiss` (FR-014) — `noticeDismissed` writes the dismissed version.
    Other tabs hear it through `changes()` → `noticeDismissedElsewhere`
    and hide their notice.
  - `switchWhenIdle` (FR-014, FR-015, FR-016) — `reloadClicked` →
    `TabChannel.requestSwitch()`. On `reloadClicked`,
    `switchRequested$`, `newerBuild$` or `unrecoverable$`, the state goes
    to `switching`, the effect waits until `selectUpdateBlocked` is
    `false`, then calls `PAGE_RELOAD`. A navigation hands the tab to the
    newest version (ngsw `assignVersion`).
  - `announceBuild` / `freezeOnNewerBuild` (FR-016) — at start,
    `announce(APP_VERSION)`. A newer `builtAt` heard from another tab →
    `BrowserStorage.freeze()` at once, then `switching('other-tab')`.
    `[OWNER: Q1]` — with A, this is also how old tabs follow a new tab
    opened on the new version.
  - `openRegistrationGate` (FR-003) — see Registration.
- `selectUpdateBlocked` (FR-015) = `selectGestureActive` (annotations) ∨
  `selectSuggestionsOpen` (search) ∨ `selectIsSubmitting` (account) ∨
  `selectInboxWaiting` (sync), each read through its domain's `index.ts`.
  Every selector tolerates its feature state being absent.

#### Clearing — FR-025

`clearSavedContent`: `accountActions.signedOut` (online or offline),
`accountActions.accountDeleted` and `accountActions.sessionLost({ reason:
'account-deleted' })` → `OfflineStore.clear()` and revoke every object URL.
The same actions already make sync remove the account's copy.

#### Components (`features/platform/components/`)

| Component           | Where                               | FR     |
| ------------------- | ----------------------------------- | ------ |
| `offline-indicator` | header, `@defer (on idle)`          | FR-019 |
| `update-notice`     | below the header, `@defer (when …)` | FR-014 |
| `app-version`       | footer line "Version <id> · <date>" | FR-018 |

`update-notice` is a non-modal `role="status"` bar with **Reload** and a
dismiss button (`aria-label="Dismiss"`). While `switching`, it shows
"Updating when you finish…", never a dialog. Mobile-first, it does not
cause horizontal scroll at 360 px.

### UI states

| View          | loading                    | error                                | empty / offline                          | data                          |
| ------------- | -------------------------- | ------------------------------------ | ---------------------------------------- | ----------------------------- |
| Search list   | as today (offline: a read) | as today (online only)               | `empty` as today; **`offline`** (FR-009) | network, or saved + "Saved …" |
| List tail     | as today                   | as today                             | **`needs-connection`**                   | —                             |
| Viewer image  | as today                   | as today; **`unavailable`** offline  | —                                        | network or saved              |
| Thumbnail     | lazy                       | placeholder                          | **placeholder "Needs a connection"**     | network or saved              |
| Update notice | —                          | install failure: none shown (logged) | `current` / `dismissed`: nothing         | `available`, `switching`      |

## File structure

```
apps/web/
├── ngsw-config.json                                   # new — FR-001, FR-002, FR-004
├── angular.json                                       # production: serviceWorker
├── package.json                                       # @angular/service-worker, fake-indexeddb [Q4], build → scripts/build.mjs, test:e2e:pwa
├── scripts/build.mjs                                  # new — ng build --define APP_BUILD (FR-018)
├── eslint.config.mjs                                  # platform zone; FR-029 rule
├── playwright.pwa.config.ts                           # new — two production builds, chromium + firefox (+ webkit if it runs workers)
├── e2e/pwa/serve-builds.mjs                           # new — node:http static server, switch build A → B
├── e2e/pwa/*.pwa-spec.ts                              # new — see Verification
└── src/
    ├── test-setup.ts                                  # fake-indexeddb/auto [Q4]
    └── app/
        ├── app.config.ts                              # provideServiceWorker + SwRegistrationOptions
        ├── app.routes.ts                              # + PLATFORM_PROVIDERS
        ├── app.component.{ts,html}                    # indicator, notice, version footer
        ├── core/
        │   ├── config/{offline-config,app-version}.token.ts
        │   ├── lifecycle/online.token.ts              # + NETWORK_ONLINE_NOW
        │   ├── http/retry.interceptor.ts              # no retry offline
        │   ├── storage/browser-storage.ts             # + freeze()
        │   ├── pwa/sw-registration-gate.ts
        │   └── offline/{offline-db,offline-store,offline-images,offline.models}.ts
        ├── features/
        │   ├── search/
        │   │   ├── data/{saved-results,saved-results.schemas}.ts
        │   │   ├── data/nasa-images.api.ts            # fetchedAt
        │   │   ├── state/search.{actions,reducer,selectors,effects}.ts
        │   │   ├── state/history.effects.ts           # remember savedBatchLoaded
        │   │   ├── pages/search/search.page.{ts,html}
        │   │   └── components/{result-row,list-tail}/…
        │   ├── annotations/
        │   │   ├── state/annotations.{actions,reducer,selectors,effects}.ts
        │   │   └── components/polygon-editor-dialog/…
        │   ├── account/
        │   │   ├── data/{pending-sign-out,account-messages}.ts
        │   │   ├── state/account.{effects,selectors}.ts
        │   │   └── index.ts                           # + selectIsSubmitting
        │   ├── sync/index.ts                          # + selectInboxWaiting, selectIsIndicatorShown
        │   └── platform/                              # new domain
        │       ├── data/{app-updates,tab-channel,platform-storage}.ts
        │       ├── state/platform.{actions,reducer,selectors,effects}.ts
        │       ├── components/{offline-indicator,update-notice,app-version}/…
        │       └── index.ts                           # PLATFORM_PROVIDERS, components
apps/api/                                              # [OWNER: Q2] A only
├── src/modules/image-assets/{image-assets.module,controller,service,schemas,errors,openapi}.ts
├── src/config/env.schema.ts                           # IMAGE_PROXY_TIMEOUT_MS, IMAGE_PROXY_MAX_BYTES
└── test/image-assets.e2e-spec.ts
```

Every new or changed `.ts` file with logic has its `.spec.ts` beside it.

## Configuration

| Variable / setting       | App | Description                                      | Required | Default                                |
| ------------------------ | --- | ------------------------------------------------ | -------- | -------------------------------------- |
| `OFFLINE_CONFIG`         | web | limit, phrases kept, max age, proxy base (token) | —        | 50 MB, 20, 7 d, `/api/v1/image-assets` |
| `APP_BUILD` (`--define`) | web | build id and time, set by `scripts/build.mjs`    | no       | `dev`                                  |
| `IMAGE_PROXY_TIMEOUT_MS` | api | upstream timeout `[OWNER: Q2]` A                 | no       | `15000`                                |
| `IMAGE_PROXY_MAX_BYTES`  | api | largest image passed through `[OWNER: Q2]` A     | no       | `20971520` (20 MB)                     |

## Edge cases & security

- **First visit did not finish** — the gate never opened, or the prefetch
  was cut off: ngsw has no complete version, so the browser's offline page
  shows (spec Edge Cases, FR-003).
- **Captive portal / a request that never ends** — navigations are served
  from the device (`performance`), and searches keep the existing timeout
  and retry rules.
- **The browser says online but nothing answers** — the network path runs
  and fails as today. Saved results are used only when the device reports
  itself offline (FR-010). This is the reading of the Key Entity
  "Connection State".
- **Aborting a search** — with the worker in control, `withFetch`'s abort
  still reaches the worker's `fetch` through the request's signal. This is
  checked in the PWA e2e (search FR-005).
- **Two versions published before acceptance** — the worker reports only
  the newest ready hash, and the dismissal is keyed by hash, so a newer
  version shows the notice again.
- **Update download fails** — `VERSION_INSTALLATION_FAILED` is logged and
  the old version keeps running. The next check tries again.
- **Broken cached version** (`unrecoverable`) — switch when idle, with the
  same gate as Reload.
- **A stale tab** (FR-016) — it freezes `localStorage` writes the moment it
  hears of a newer build. Its IndexedDB connection closes on
  `versionchange`. Its sync leader lock is released by the reload.
- **IndexedDB unavailable or refusing** (private mode, quota) — the store
  answers "not saved", and the app runs as if nothing were offered for
  offline use, with no error shown (FR-027).
- **Shared computer** — every sign-out clears the store (FR-025). Object
  URLs are revoked. Saved content never includes `/api` responses
  (FR-023).
- **Proxy (Q2 A)** — fixed host, strict path pattern, no redirects, no
  cookies forwarded, `image/*` only, size cap, timeout. The logs carry the
  NASA id and status, never headers. The route is rate-limited by the
  global throttler.
- **Interplay with other branches** — `perf/lcp-waterfall` (not merged
  here) changes how the viewer dialog is opened (`LazyDialog`). The
  annotations tasks rebase onto it if it lands first. Prerendering
  `/search` (perf item 8, undecided) would add a prerendered
  `search/index.html` that `ngsw-config.json` must list. Both are
  re-checked at T690.

## Verification

- **Unit** (Vitest, test names carry the FR):
  - `offline-store.spec.ts` (fake IndexedDB `[OWNER: Q4]`): FR-026 budget
    and an item over the limit, FR-028 order (polygons last, least recently
    used first), FR-011 orphan thumbnails, FR-008 `keepResults` (20, 7
    days), FR-027 quota refusal is silent, FR-017 upgrade drops stores,
    FR-025 `clear`.
  - `offline-images.spec.ts`: proxy URL, object URL reuse and revocation.
  - `saved-results.spec.ts`: round trip, Zod rejection, expiry.
  - `search.reducer` / `.effects` / `.selectors`: FR-009 hit, miss and no
    retry, FR-010 online never reads, tail `needs-connection` and
    reconnect, FR-007 save on page 1 only, FR-008 prune.
  - `result-row` and `polygon-editor-dialog`: three image branches each
    (FR-011, FR-012).
  - `retry.interceptor`: FR-012, no retry offline.
  - `account.effects`: FR-024 offline sign-out and the pending
    settlement order; FR-022 offline sign-in message.
  - `platform` reducer, selectors and effects (marbles): FR-013 schedule
    and offline skip, FR-014 notice, dismissal and other tabs, FR-015 gate,
    FR-016 switch and freeze, FR-025 clear, FR-003 gate.
  - `browser-storage` `freeze`.
- **API e2e** (`[OWNER: Q2]` A, upstream mocked): 200 with type and
  length, 422, 404, 413, 502 on a redirect or non-image, 504.
- **PWA e2e** (`pnpm --filter web test:e2e:pwa`, production builds A and B
  served by `serve-builds.mjs`; outside `pnpm verify` because of the two
  builds, and run in T685):
  - SC-001 / FR-001 / FR-004: a repeat visit makes zero requests for app
    files.
  - FR-002: go offline, then open `/account/sign-in` and `/privacy`.
  - SC-003: offline start within 2 s, 20 attempts with restarts (Chromium
    and Firefox).
  - User Story 2 scenarios 1–6 and SC-004 / SC-005 (a saved image with its
    polygons).
  - User Story 3 scenarios 1, 2, 3 and 6 with build B (two pages).
  - User Story 5 and SC-009 (the existing sync mocks).
  - SC-010: after sign-in, sync and sign-out, Cache Storage and IndexedDB
    hold no `/api` URL and the store is empty.
  - User Story 6 with a 1 MB limit.
  - FR-030: after the page closes, the mocks see no request.
  - First step (T680): confirm that Playwright's `context.route`
    intercepts requests made by the worker. If it does not, the static
    server mocks `/api` itself.
- **Measurements** (`pnpm --filter web perf`): SC-001 (1 s, throttled
  mobile), SC-002 (score ≥ 90, time to typing within +5 %, compared with
  `main`), SC-003 timing.
- **Manual / QA**: the FR-020 matrix — Chrome, Edge, Firefox and Safari on
  desktop, and Chrome Android and Safari iOS — for offline start and the
  update notice; WebKit in Playwright may not run workers. Then
  `/qa docs/specs/platform/pwa/spec.md`.

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md) (NgRx),
  [ADR-0003](../../../adr/0003-nasa-images-over-other-public-apis.md) (no
  CORS on assets — the root of Q2); to come after the owner's answers:
  service worker (Q1), saved-content storage (Q4), image proxy (Q2 A).
- Wraps: `search/typeahead-results`, `search/query-history`,
  `annotations/polygon-editor`, `auth/accounts`, `sync/user-data`.
