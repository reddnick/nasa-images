---
spec: ./spec.md
tasks: ./tasks.md
status: Implemented
owner: '@reddnick'
created: 2026-12-05
updated: 2026-12-07
related-adrs: [ADR-0002, ADR-0003, ADR-0010, ADR-0011, ADR-0012]
---

# Plan: PWA

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Decisions (owner, 2026-12-05)

The four questions this plan raised are answered; the owner chose the
recommended option each time (`HANDOFF.md` → Decisions, 2026-12-05). The
sections below follow these answers.

- **Q1 — Service worker: the Angular service worker.** Owner: "Angular SW
  (Recommended)". `@angular/service-worker` 22.3.2, first-party, no build
  step of our own. Its two built-in behaviours are now in the spec: a new
  tab opened next to an old one starts on the newest downloaded version
  (`assignVersion` in `ngsw-worker.js`), and the worker's own check on
  each navigation is attempted offline, where it fails on the device. →
  FR-013 and FR-014 _(changed 2026-12-05)_; «Platform › Updates». Not
  chosen: our own worker, Workbox. ADR: T600.
- **Q2 — NASA images: a same-origin image proxy in the API, used only to
  save.** Owner: "A proxy in the API for saving (Recommended)". On
  2026-12-05 only 8 of 26 asset URLs (thumb, small and medium of 12 "moon"
  results) answered with `Access-Control-Allow-Origin`. CloudFront caches
  the answer without `Vary: Origin`, so the header depends on whichever
  request filled the edge cache. An opaque image hides its size, and
  browsers count it as about 7 MB of quota. Showing images online is
  unchanged. → spec Out of Scope and Assumptions _(changed 2026-12-05)_;
  «API contract». Not chosen: saving only what arrives with CORS, storing
  opaque responses, no image saving. ADR: T602.
- **Q3 — Thumbnails: only those shown on screen are saved.** Owner: "Only the
  shown ones (Recommended)". → FR-011 _(changed 2026-12-05)_; «Search ›
  Thumbnails».
- **Q4 — Saved content: IndexedDB through our own small wrapper**
  (`core/offline/offline-db.ts`), with `fake-indexeddb` as a dev
  dependency for unit tests. Owner: "IndexedDB, own wrapper
  (Recommended)". IndexedDB's quota is separate from the `localStorage`
  where the user's own data lives (FR-027). Not chosen: `idb`, or Cache
  Storage with a `localStorage` index. ADR: T601.

## Summary

The PWA is a set of web-only changes plus one API route used only to save images (Q2);
nothing in the tier 1 or tier 2 behaviour changes while the device is
online (FR-010).

- **The app on the device** (FR-001–FR-004, FR-020): the Angular service
  worker (Q1) prefetches every built file, including every lazy
  chunk, and serves navigations from `index.html`. It caches no data and
  no API response (no `dataGroups`). It registers only after the search
  page is usable and no search is in flight. There is no web app manifest,
  so no browser offers installation (spec Out of Scope).
- **Saved content** (FR-007, FR-008, FR-011, FR-017, FR-026–FR-028): a new
  domain-free `core/offline/` holds the Offline Store in IndexedDB
  (Q4), with byte accounting, least-recently-used eviction and
  images with polygons last. Search saves the first batches and their
  thumbnails once shown on screen (Q3) and prunes them to the 20 most recently used
  history phrases. Annotations saves the viewer's image (through the proxy
  route of Q2) and marks images with polygons.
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
  open, viewer open, account form pending, sync inbox waiting) before they reload. A tab
  that sees a newer build freezes its `localStorage` writes down to
  compare-and-set (QA 2026-12-06 BUG 2). The build id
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
| FR-011         | Web › Search › Thumbnails; Web › Annotations; API contract                                          |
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

### Offline Store — IndexedDB `nasa-search-offline`, version 1 (Q4)

There are two object stores: metadata kept apart from bodies, so a budget
scan never reads a blob.

**`entries`** (key path `key`; no index — the budget reads every row's
`bytes` anyway and sorts at most about 1 100 rows by `lastUsedAt` in
memory, _review, 2026-12-06_):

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
entry still lists. An item larger than the limit on its own is not saved
(`too-large`, logged once per session).
A `QuotaExceededError`, or any IndexedDB failure, aborts the transaction:
the item is simply not saved, and each kind of failure is logged once per
session (a later, different failure is logged too — review, 2026-12-06)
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
| `nasa-search.offline.clear-owed.v1`       | `{ at }` — a clear of saved content owed    | FR-025 |

One tab key, in `sessionStorage` (`SwitchGuard`, QA 2026-12-06 BUG 3):
`nasa-search.app.switched-from` — `[{ from, toward }]`, the switches this
tab made on its own (from build id, toward a build id, `switch` or
`unrecoverable`), at most 20. A switch already recorded in an earlier load
of the tab, from the build it runs now, is not made again.

The existing keys (`nasa-search.history.v1`, `nasa-search.annotations.v1`,
`nasa-search.sync.v1` and its outbox) are untouched (FR-017, FR-027).

### Build id (FR-018, FR-016)

`APP_BUILD` = `{ id: '<git short sha>', builtAt: '<ISO time>' }`. It is
injected at build time by `apps/web/scripts/build.mts`, which runs
`ng build --stats-json --define APP_BUILD=…` (`unknown` outside git); its
pure parts live in `scripts/app-build.mts` with a `node:test` spec, and
`pnpm build` chains `preload-first-page.mts` and `check-prebuilt-pages.mts`
after it (prerender hand-off) _(T659, 2026-12-06)_. In development (`isDevMode()`, `ng serve`, `ng test`) the `typeof APP_BUILD === 'undefined'` fallback
(`{ id: 'dev', builtAt: '1970-01-01T00:00:00Z' }`) covers `ng serve` and
`ng test`. Exposed as the `APP_VERSION` token
(`core/config/app-version.token.ts`). Builds are ordered by `builtAt`. A production build without it fails loudly when the app starts (`resolveAppBuild`); `build:csr` goes through `scripts/build.mts` too _(review, 2026-12-06)_.

## API contract

One new route, used only to save images (Q2). The existing
`DELETE /api/v1/sessions/current` serves FR-024 unchanged. `/api`
already answers `Cache-Control: no-store` (auth/accounts plan,
`app.setup`), which backs FR-023.

### Module `image-assets` (`apps/api/src/modules/image-assets/`)

Controller → Service → `NasaAssetSource`. There is no repository and no
entity: nothing is stored. The source is the boundary that does the
upstream `fetch`, and unit tests replace it with a fake. It is an abstract
class (the DI token, like `Clock`); `FetchNasaAssetSource` is the real one,
and it answers a result union (`ok`, `status`, `too-large`, `timeout`,
`failed`) instead of throwing, so the service owns every error code.

- **Allow-list (not an open proxy).** `image-assets.constants.ts`:
  `NASA_ASSET_ORIGINS = ['https://images-assets.nasa.gov'] as const` is a
  product rule, so it is a constant, not env. The client never sends a
  host or a URL: the service builds
  `new URL('/image/' + encodeURIComponent(nasaId) + '/' + encodeURIComponent(fileName), origin)`
  and re-checks the result before fetching. Its `origin` must be in the
  list, and its `pathname` must equal the expected
  `/image/<nasaId>/<fileName>`, which defeats `%2F` and `..` tricks.
  Upstream redirects are refused (`redirect: 'error'`), so a redirect
  cannot leave the list.
- **Upstream request.** `GET` with no cookies, no client headers forwarded
  and `Accept: image/*`, under
  `AbortSignal.timeout(IMAGE_ASSETS_TIMEOUT_MS)`.
- **Size limit.** A `Content-Length` above `IMAGE_ASSETS_MAX_BYTES` is
  refused before the body is read. Without a length, the body is read
  chunk by chunk and aborted the moment it passes the limit. The image is
  buffered, never more than the limit, before the response starts, so a
  failure can still answer with an error envelope.
- **Type check.** The upstream `Content-Type` must be `image/jpeg`,
  `image/png` or `image/gif`. It is checked against the file extension's
  family (`.jpg`/`.jpeg` → `image/jpeg`).
- **Throttling.** The general per-IP throttle (`API_REQUESTS_PER_MINUTE`,
  auth/accounts FR-011) applies first. On top of it, an own per-IP limit,
  `ImageAssetLimiter` (the shape of `SyncPushLimiter`), allows
  `IMAGE_ASSETS_PER_MINUTE` saves per IP and answers `429
image-assets.too-many-requests` with `Retry-After`. The web saves at
  most one image per viewer open and one per thumbnail shown, and only
  while online.
- **Fetches in flight** _(review of `feat/platform-pwa`, 2026-12-05)_.
  The per-minute limit alone let one source run its whole minute's quota
  at once — with the defaults about 120 × 20 MB buffered and 120 open
  upstream sockets for up to 15 s each. `ImageAssetFetchSlots` caps the
  fetches in flight at `IMAGE_ASSETS_MAX_IN_FLIGHT` for every source
  together and `IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP` per source, so the
  worst case is `IMAGE_ASSETS_MAX_IN_FLIGHT × IMAGE_ASSETS_MAX_BYTES`
  (16 × 20 MB = 320 MB). A slot is taken before the minute limit (a
  refusal spends none of the quota) and released in a `finally` on every
  outcome. When the client disconnects (`close` on the response before it
  is sent) the controller aborts the upstream fetch, so a dropped request
  frees its slot at once rather than at the timeout. Over a cap: `429
image-assets.too-many-in-flight` with `Retry-After: 2` — its own code,
  because it clears in seconds, not within the minute. In process memory,
  exact for one process.
- **Response envelope.** The controller returns a Nest `StreamableFile`.
  `ResponseInterceptor` gains one rule: a `StreamableFile` passes through
  unwrapped, while every JSON route keeps the `{ data }` envelope. Errors
  keep the error envelope through `GlobalExceptionFilter`.
- **Logging.** Each failure is logged with the NASA id, the upstream
  status and the elapsed time. Headers and bodies are never logged.
- **Swagger** (`image-assets.openapi.ts`, `@ApiImageAsset()`):
  `@ApiTags('image-assets')`, an `@ApiOkResponse` whose `content` lists
  `image/jpeg`, `image/png` and `image/gif`, each `{ type: 'string',
format: 'binary' }` — not `@ApiProduces`, which would type every error
  response as an image and hide the route's own 429 from
  `withThrottleResponses` — a params-only 422 (a `GET` has no body, so no
  400 or 415, like the sync pull), and every error below with its code.
- **Source IP.** The controller reads `@Ip()` (`req.ip`, trusted hops
  only) and the service takes the limiter before anything else, so a
  refused save never reaches NASA.

### `GET /api/v1/image-assets/:nasaId/:fileName` — FR-011, FR-006

**Auth:** none — public content. Throttled as above.

**Params** (`imageAssetParamsSchema` in `image-assets.schemas.ts`, type
`ImageAssetParamsInput`):

| Field      | Type     | Required | Validation                                                                                                                                                                                                                                                                                |
| ---------- | -------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nasaId`   | `string` | yes      | 1–200 chars after decoding, no `/`, `\`, `..`, not `.`, no control characters (NASA ids may have spaces)                                                                                                                                                                                  |
| `fileName` | `string` | yes      | ≤ 250 chars, `<name>~(thumb\|small\|medium\|large\|orig).(jpg\|jpeg\|png\|gif)` in any case, the name without `/` or `\`, no control characters. The case is spelled out (`[tT][hH]…`) instead of the `i` flag, so the pattern Swagger publishes is the one enforced (review, 2026-12-05) |

**Response `200`:** the image bytes. This is the one binary route, so
there is no JSON envelope. Headers:

- `Content-Type`: the upstream one, from the allowed three.
- `Content-Length`.
- `Cache-Control: public, max-age=86400, immutable`, because NASA asset
  URLs do not change content.
- `Cross-Origin-Resource-Policy: same-origin`.
- `X-Content-Type-Options: nosniff`.

**Errors** (`ImageAssetsErrorCode` in `image-assets.errors.ts`, JSON
error envelope):

| Status | Code                              | When                                                                                                                     |
| ------ | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 422    | `validation.failed`               | params fail the schema (`details` per field)                                                                             |
| 404    | `image-assets.not-found`          | upstream 403 or 404 (S3 answers 403 for a missing key); a built URL that fails the re-check (NASA is not asked)          |
| 413    | `image-assets.too-large`          | upstream size over `IMAGE_ASSETS_MAX_BYTES`                                                                              |
| 429    | `image-assets.too-many-requests`  | over `IMAGE_ASSETS_PER_MINUTE` for this IP (`Retry-After`)                                                               |
| 429    | `image-assets.too-many-in-flight` | this IP has `IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP` fetches open, or all IPs `IMAGE_ASSETS_MAX_IN_FLIGHT` (`Retry-After: 2`) |
| 429    | `http.too-many-requests`          | over the general throttle                                                                                                |
| 502    | `image-assets.upstream-failed`    | upstream 5xx or any other non-200, a redirect, a type not allowed or not the extension's, an empty or broken body        |
| 504    | `image-assets.upstream-timeout`   | no complete answer within `IMAGE_ASSETS_TIMEOUT_MS`                                                                      |

The web treats every error the same way: the image is simply not saved
(FR-027). Logging happens only on the server.

## Web

No new route: every page stays under the lazy parent of `app.routes.ts`,
which gains `...platform.PLATFORM_PROVIDERS` after `SYNC_PROVIDERS`.

### Service worker — FR-001, FR-002, FR-004, FR-020, FR-023, FR-030 (Q1)

- `pnpm --filter web add @angular/service-worker@22.3.2`. The
  `angular.json` production configuration gets
  `"serviceWorker": "ngsw-config.json"`. Development and `ng test` have no
  worker (`enabled: !isDevMode()`).
- `apps/web/ngsw-config.json`: `index` is `/index.csr.html` — every
  navigation the worker answers draws the app from the device; the
  prebuilt pages (`/index.html`, `/search/index.html`,
  `/privacy/index.html`) serve only pages that come from the network
  (owner, 2026-12-06: "A: index.csr.html for every address"; prerender
  FR-019 changed 2026-12-06). One asset group `app`, with `installMode`
  and `updateMode` `prefetch`, the four HTML files, `/favicon.ico`,
  `/*.css`, `/*.js` and `/media/**`. Every lazy chunk is included, so each
  screen is on the device after one complete visit (FR-002).
  `navigationUrls`: `/**` minus `/api/**`, files with an extension, and
  `__` paths. `navigationRequestStrategy: 'performance'` means a
  navigation never waits for the network (FR-001, SC-001). The
  production `index` option sets `preloadInitial: true`: with
  `serviceWorker` on it defaults to `false` and would drop the prebuilt
  pages' `modulepreload` links (prerender hand-off).
- `pnpm build` ends with `ngsw-config dist/web/browser ngsw-config.json`:
  `preload-first-page.mts` rewrites every HTML file after `ng build`, so
  the `ngsw.json` the builder wrote would hash the old files and the worker
  would refuse its own version; regenerating it last keeps every hash true.
- **The pages carry no hash** _(production 2026-12-07)_: `pnpm build`
  ends with `scripts/ngsw-unhashed-pages.mts`, which drops the four HTML
  files from `ngsw.json`'s `hashTable` and leaves them in the `app`
  group's `urls`. Netlify's free plan appends its badge (a comment and a
  `<script>` after `</html>`) to every HTML answer, so no page ever
  matched its hash and the worker refused every version
  (`EXISTING_CLIENTS_ONLY`, "Hash mismatch"). A URL without a hash is
  still prefetched at install, in the same all-or-nothing step as the
  scripts, into that version's cache; the worker just stores it as
  served (`cacheBustedFetchFromNetwork` checks only hashed URLs). Scripts,
  styles and media keep their hashes. The step fails the build if a page
  or the `index` would not be prefetched. The version still changes with
  every build (`ngsw.json`'s `timestamp`).
- **HTML is `no-cache, max-age=31536000`** (`_headers`, written by
  `scripts/deploy/netlify-files.mjs`; the PWA test server the same). The
  worker revalidates an unhashed file its `Cache-Control` calls stale
  (`needToRevalidate` reads only `max-age`), into the version that holds
  it: with `no-cache` alone, every start downloaded the page again, and
  a newer deployment's page landed in the old version's cache, over
  scripts that version does not hold — a broken offline start if the new
  version then failed to install. The `max-age` keeps each version's
  pages as installed; `no-cache` still makes browsers revalidate on every
  use. Page addresses (`/`, `/search`…) stay `no-cache`: the worker never
  stores them.
  The builder also forces `index` to `index.csr.html` with prerender on,
  the same file the config names. The prebuilt-page suite blocks workers
  (`serviceWorkers: 'block'`): it checks the pages, and its self-signed
  HTTPS server cannot register one; the worker has its own suite
  _(T658, 2026-12-06)_. There are **no `dataGroups`**:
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
`{ provide: SwRegistrationOptions, useFactory: swRegistrationOptions }`
(the documented override, `core/pwa/sw-registration.ts`). That gives `enabled: !isDevMode()` and a `registrationStrategy`
returning `inject(SwRegistrationGate).opened$`.
`core/pwa/sw-registration-gate.ts` is a one-shot gate that the platform
effect `openRegistrationGate` opens only once all of these hold: the first
page has rendered with nothing in flight (`ApplicationRef.isStable` — a
first batch loading is a pending task, so this covers "no first batch
`loading`" on the search page and lets `/privacy` and `/account` open it
too), and the window `load` has fired. The effect then waits for the
browser's next idle moment (`WHEN_IDLE`: `requestIdleCallback`, timeout
2 s). `checkForUpdates` starts only once the gate is open _(T655,
2026-12-06)_. The prefetch of the whole app therefore never competes with
the first search (SC-002).

### Core

- **Offline Store** (`core/offline/`, FR-026–FR-028, FR-017; Q4):
  - `offline-db.ts` — `OfflineDb`: opens the database through
    `inject(DOCUMENT).defaultView.indexedDB`, runs upgrades, closes on
    `versionchange` (logged: this tab saves nothing until it reloads) and
    wraps requests in promises. Without IndexedDB, or when it refuses to
    open, every call resolves to "nothing saved" (logged once). An open
    that an older tab blocks (`blocked`), or that does not settle within
    `openTimeoutMs`, answers "nothing saved" meanwhile instead of holding
    every call; if it succeeds later, the calls from then on use it
    _(review, 2026-12-06)_.
  - `offline-store.ts` — `OfflineStore`: `put(entry, payload)` (budget
    above; answers `'saved' | 'too-large' | 'unavailable'` —
    `OfflinePutResult`, _review, 2026-12-06_), `read(key)` (touches `lastUsedAt`), `remove(keys)`,
    `keepResults(phrases)` (FR-008: removes `results:*` not listed or
    older than `resultsMaxAgeMs`, then orphan thumbnails),
    `setPolygons(resultIds)` (FR-028), `clear()` (FR-025). No method
    throws: failures resolve to `'unavailable'`, `false` or `null`. Every call that removes
    entries — eviction, `remove`, `keepResults`, an unreadable entry on
    `read`, a batch saved again without some of its rows — also removes the
    thumbnails no remaining batch lists, and `removed` (an `Observable` of
    keys) tells this tab what went once the transaction commits — a body
    replaced by a new save under the same key too _(review, 2026-12-06)_ —
    so `OfflineImages` can revoke object URLs and read the new body next.
  - `offline-images.ts` — `OfflineImages`: `save(kind, key, assetUrl,
hasPolygons = false)` (the last for a viewer image, FR-028) maps the
    asset URL `https://images-assets.nasa.gov/image/<id>/<file>`
    to `<imageProxyBase>/<id>/<file>` (any other URL is not saved),
    downloads it same-origin (Q2) and `put`s the blob (`save` answers
    `true` only for `'saved'`; every other outcome is logged where it
    happens); any error answer,
    or a body that is not `image/*`, means "not saved" (FR-027), logged
    once per session. It runs at most 2 downloads at once and
    queues the rest, below the API's `IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP`
    (4), so thumbnails shown together are not refused with
    `image-assets.too-many-in-flight` _(review, 2026-12-05)_. A download
    gives up after `downloadTimeoutMs` (20 s, above the proxy's 15 s
    upstream timeout), so a stalled one frees its slot _(review,
    2026-12-06)_.
    `source(key)` returns an object URL for the session, created once and
    revoked when the entry goes or on `clear()` (it listens to
    `OfflineStore.removed`).
  - `offline.models.ts` — `OfflineEntry` (a union by `kind`),
    `OfflineKind`, `OfflineRecord`, `offlineKey` (the one place that spells
    the keys) and `isOfflineEntry`, a hand-written check of a row read back
    (no Zod in `core`, like `core/validation`); a row of another shape is
    removed, never used (FR-017).
- **Config** — `core/config/offline-config.token.ts`, `OFFLINE_CONFIG`:
  `limitBytes` 50 MB, `resultsKept` 20, `resultsMaxAgeMs` 7 days,
  `imageProxyBase` `/api/v1/image-assets`, `openTimeoutMs` 3 s, `downloadTimeoutMs` 20 s. Tests
  shrink the limit (User Story 6, Independent Test).
- **Connection** — `core/lifecycle/online.token.ts` gains
  `NETWORK_ONLINE_NOW: () => boolean` (`navigator.onLine`; no window means
  online), for the checks that need the value now.
- **Retry** (FR-012, FR-009) — `retry.interceptor.ts` rethrows at once,
  without waiting, when `NETWORK_ONLINE_NOW()` is `false`.
- **Offline 504** (FR-019) _(QA 2026-12-06 BUGs 6, 7)_ — `error.interceptor.ts`
  maps a `504` without our API's error envelope to `network.offline` while
  `NETWORK_ONLINE_NOW()` is `false`: offline, the Angular worker answers a
  request it could not send with a `504` of its own (`safeFetch`), which
  otherwise read as "the service is busy".
- **Freeze** (FR-016; _changed 2026-12-06, QA BUG 2, owner: "Compare-and-set"_)
  — `BrowserStorage.freeze()`: from then on a write lands only by
  compare-and-set. `BrowserStorage` keeps what the tab last knew of each
  key — read before the freeze, or written by the tab itself; a key nobody
  holds counts as known absent — and a `set`, `trySet` or `remove` reaches
  the profile only while the profile still holds that value, so the newer
  build has not written the key since. Otherwise `set` keeps the value in
  memory and returns `false`, `remove` hides the key in this tab only, and
  `trySet` changes nothing and returns `false` (its whole-or-nothing
  promise to sync FR-017). Reads after the freeze still see what other
  tabs write, and never count as knowing the key. It is logged once, and
  called only by the platform effect that sees a newer build. Before the
  change every write after the freeze stayed in memory, and a polygon
  finished while the tab waited for its switch was lost (SC-006).
- **Lint rule** (FR-029) — `eslint.config.mjs`: `no-restricted-syntax` on
  a `persist()` call on anything named `storage`
  (`CallExpression[callee.property.name='persist']` with
  `[callee.object.property.name='storage']` or
  `[callee.object.name='storage']`), with the message "FR-029: never ask
  the browser to persist storage" — the history and annotations effects
  named `persist` stay allowed. Its failing fixtures live in
  `scripts/eslint-rules.spec.mts` (`ESLint.lintText` with the real config,
  run by `pnpm test`). It also gets the
  `features/platform` zone in `import-x/no-restricted-paths`, which may
  import `account`, `search`, `annotations` and `sync` through their
  `index.ts` only.

### Search — FR-005, FR-007–FR-012

#### Saved results — FR-007, FR-008

- `data/saved-results.ts` — `SavedResults` (domain wrapper over
  `OfflineStore`): `save(batch, fetchedAt)`, `read(phrase)` (`null` when
  missing, unreadable or older than 7 days; an expired entry is removed),
  `keepOnly(phrases)`.
- `NasaImagesApi.search` returns `FetchedBatch` (`{ batch, fetchedAt }`),
  `fetchedAt` from the response `Date` header, and `batchLoaded` carries
  it. A batch served from the 5-minute memory cache carries its original
  time, because the cached `HttpResponse` keeps its headers. `Date` is not
  a CORS-safelisted header: unless NASA lists it in
  `Access-Control-Expose-Headers`, the app cannot read it and uses the
  receive time, so a cache hit can be saved up to 5 minutes "younger" than
  it is _(T621, 2026-12-06)_.
- Effects (`search.effects.ts`):
  - `saveFirstBatch` — `batchLoaded` with `page === 1` and not from
    storage → `SavedResults.save`. Fire and forget; failures are logged
    once (FR-027).
  - `pruneSavedResults` — `selectStoredEntries` (history) changes,
    `debounceTime(500)` → the 20 phrases with the newest `lastUsedAt` →
    `keepOnly`. This also runs once at start, so 7-day expiry applies
    without a search (FR-008) — but only once `selectHistoryHydrated` is
    `true`: the empty history before hydration would remove every saved
    batch _(T623, 2026-12-06)_.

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

- `loadMore` with `savedAt !== null` (a saved list is shown only offline)
  sets the tail to `needs-connection` ("More results need a connection")
  instead of `loading`. A new `connectionReturned` action (effect on
  `NETWORK_ONLINE`) sets `savedAt` back to `null` and turns a
  `needs-connection` tail back to `idle`, so scrolling resumes and the
  next batch comes from the network (spec Edge Cases). Nothing is reloaded
  (User Story 2, scenario 6). `savedThumbnailsResolved` carries the phrase
  and is ignored for another one _(T622, 2026-12-06)_. A list from the
  network that goes offline ends the same way _(QA 2026-12-06 BUG 7)_:
  `loadNextPage` reads `NETWORK_ONLINE_NOW()` and, offline, requests
  nothing and dispatches `nextBatchNeedsConnection({ phrase })`, which
  turns a `loading` tail to `needs-connection`; `connectionReturned`
  turns that tail — or an `error` tail whose code is `network.offline` —
  back to `idle`.
- History: `savedBatchLoaded` counts as a completed search with matches
  (the `remember` effect also listens to it, FR-005). `savedBatchMissing`
  is never remembered (FR-009).
- UI (`search.page.html`): `offline` renders through `app-async-state`'s
  empty slot with "“<phrase>” needs a connection — it has not been saved
  for offline use". A ready list with `savedAt` shows "Saved <relative
  time>" above the rows (FR-009). The `needs-connection` tail is a new
  case in `list-tail`.

#### Thumbnails — FR-011, FR-012 (Q3)

- `result-row` gains inputs `savedSrc: string | null` and
  `offline: boolean`, and an output `shown` (from `(load)`). It has three
  branches: `savedSrc` → `<img [src]>` (blob — NG02952 rules out `ngSrc`),
  `offline` without one → the existing placeholder with the label "Needs
  a connection", otherwise the existing `ngSrc` image.
- `thumbnailShown({ url })` → effect `saveThumbnail`: online, the URL is
  a thumbnail of the current list's first `batchSize` rows (the batch that
  is saved), not yet saved this session →
  `OfflineImages.save('thumbnail', …)`; a failed save may be tried again
  when the row is shown again. `result-list` passes `savedThumbnails`,
  `offline` (the page's `NETWORK_ONLINE` signal) and `thumbnailShown`
  through _(T625, 2026-12-06)_. A row never shown on screen is
  never downloaded for saving (FR-011, changed 2026-12-05), and offline
  it shows the "Needs a connection" placeholder.
- `savedBatchLoaded` → effect `resolveSavedThumbnails` →
  `savedThumbnailsResolved({ sources })` fills `savedThumbnails`.

### Annotations — FR-006, FR-011, FR-012, FR-028

- `polygon-editor-dialog`: the picture's source is a union selected from
  the store (`selectViewerImage(id)`, `null` while pending),
  `ViewerImageSource = { kind: 'network' } | { kind: 'saved'; src } |
{ kind: 'unavailable' }` — `network` carries no URL, the dialog already
  has the search result's _(T630, 2026-12-06)_. `viewerOpened` and
  `viewerRetried` set it back to pending. `saved` renders `<img [src]>`, `network` renders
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
  - `markPolygons` — once `selectAnnotationsHydrated`, `selectStoredAnnotations`
    changes → `OfflineStore.setPolygons(ids with ≥ 1 polygon)` (FR-028); not
    before, or the empty state would unmark every saved image _(T631,
    2026-12-06)_.
- The editor itself is unchanged: it already works from the device
  (FR-006).

### Account — FR-022, FR-024

- `data/pending-sign-out.ts` — `PendingSignOut` over `BrowserStorage`
  (`mark()`, `isOwed()`, `settle()`).
- Account menu (FR-024, changed 2026-12-06): in the `unavailable` state
  the menu also offers "Sign out" while the device is offline — the
  shell passes `offline` from `NETWORK_ONLINE` to `app-account-menu`; sync
  removes the account's copy on that sign-out even though no session was
  known before it (`reconcile`, `previous === null` with reason
  `signed-out`).
- `signOut` effect: after `SignOutChecks.confirm()` agrees (sync's warning
  about waiting changes), if `NETWORK_ONLINE_NOW()` is `false` it does
  `PendingSignOut.mark()` → `signedOut()` with no request (FR-024). Online,
  it behaves as today, and a failure keeps the device signed in
  (auth/accounts FR-010).
- New effect `settlePendingSignOut` — at start, on every return of the
  connection and every minute while online (`OWED_SIGN_OUT_RETRY_MS`;
  review 2026-12-06: a debt the browser refused to store — `mark()` answers
  `false`, logged — lives only as long as the tab), if a sign-out is owed: `AccountApi.signOutOwed()` (the same
  `DELETE /sessions/current`, with `REPORTS_SESSION_LOSS` off, so its `401`
  never reads as a lost session). `204` or `401` settles it; anything else
  keeps it for the next connection. `checkSession`, `signIn` and `signUp`
  try to settle it first, so it is the first account request from the
  device (FR-024, spec Edge Cases). While it cannot be sent, `checkSession`
  answers `sessionAbsent({ reason: 'none' })` without asking about the old
  session, and sign-in and sign-up fail as `unavailable` _(T641,
  2026-12-06)_.
- Offline sign-in and sign-up (FR-022): with `NETWORK_ONLINE_NOW() ===
false`, a submit fails at once with `ACCOUNT_MESSAGES.needsConnection`
  ("Signing in needs a connection." / "Creating an account needs a
  connection.") and makes no request.
- An offline start while signed in: `checkSession` fails at the connection
  → `session: unavailable`, as today. Sync keeps the account's copy and
  shows "Waiting — offline" (sync decision 2026-12-04, "Yes, show it").
  The account menu never shows "signed out" for `unavailable` — this is
  verified, not changed. New effect `recheckSessionWhenOnline` _(QA
  2026-12-06 BUG 5)_: when `NETWORK_ONLINE` goes from `false` to `true`
  and the session is `unavailable`, it dispatches `sessionCheckRequested`
  — what "Try again" does — so sync, once the session is confirmed, sends
  what waits within `sync/user-data` FR-015's 10 s.
- `index.ts` also exports `selectIsSubmitting` (any of sign-in, sign-up,
  password change or deletion `pending`) for FR-015.

### Sync — FR-015, FR-019, FR-022

One behaviour change _(QA 2026-12-06 BUGs 4, 6)_: push and pull run only
while sync's `online` is `true` (`whenLeading`), so a change made offline
waits as "Waiting — offline" and goes when the connection returns; and
`started` applies a connection already known to be lost, so a start
offline reads "Waiting — offline" whatever the leader last wrote (a
failure the user must act on stays). Otherwise no behaviour change. `index.ts` also exports `selectInboxWaiting` (remote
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
  `SwUpdate` (injected optionally): `isEnabled`, `ready$`
  (`VERSION_READY` → `latestVersion.hash`; `VERSION_INSTALLATION_FAILED`
  is logged on the way, no stream of its own), `unrecoverable$`, `check()`
  (a failed check is logged and answers `false`) _(T651, 2026-12-06)_.
- `data/tab-channel.ts` — `TabChannel` on `BroadcastChannel('nasa-search.app')`;
  `announce()` (this tab's `APP_VERSION`) also records it under
  `nasa-search.app.newest-build` when it is the newest, so a tab that
  starts later — or a browser without the channel — finds it:
  `requestSwitch()`, `newerBuild$` (the record at start, the channel, the
  record's changes; only builds newer by `builtAt`) and
  `switchRequested$`. Without a channel, `requestSwitch()` reaches no
  other tab _(T652, 2026-12-06)_.
- `data/platform-storage.ts` — `PlatformStorage`: the dismissed version
  (`dismissedVersion()`, `dismiss()`, `dismissedElsewhere$`).
- Effects:
  - `checkForUpdates` (FR-013) — once the gate is open: `check()` at
    start, then `interval(60 min)`, both only while `online`. An error is
    logged; a half-downloaded update leaves the old version running (spec
    Edge Cases). The worker also checks by itself on each navigation; that
    check cannot be switched off, and offline it fails on the device
    without sending anything (FR-013, changed 2026-12-05).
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
    This is also how old tabs follow a new tab that the worker started
    on the new version (FR-014, changed 2026-12-05). _QA 2026-12-06 BUG 3:_
    a tab reloads on its own at most once for the same build or reason
    from the same build (`SwitchGuard`; `followOtherTabs` too). A newer
    build it already reloaded for and was not given — the worker serves an
    older one now, as after a release withdrawn — is not followed: the tab
    logs it, records its own build as the newest
    (`TabChannel.recordAsNewest()`), and stays unfrozen. Without it a
    newest-build record older than the served build reloaded the tab
    without end.
  - `recoverDegradedWorker` _(QA 2026-12-06 re-test BUG 1)_ — online, when
    the gate opens and with each hourly check, `WorkerHealth.isDegraded()`
    reads the worker's documented debugging page `ngsw/state`; on
    `EXISTING_CLIENTS_ONLY` or `SAFE_MODE`, `WorkerHealth.reinstall()`
    registers the same script under another address
    (`ngsw-worker.js?reinstall=<time>`, same scope). The browser installs a
    new instance, which reads the versions already on the device and
    downloads what is missing, so the visit that finds the worker stuck
    makes the app ready offline. Nothing in `ngsw-config.json` or the
    worker re-tries a failed install by itself; the worker's code is not
    touched (ADR-0010). The next start registers `ngsw-worker.js` again —
    one more instance, which finds everything cached.
  - `versionServed` _(QA 2026-12-06 BUG 3)_ — `AppUpdates.served$`
    (`NO_NEW_VERSION_DETECTED`'s hash) → `versionServed({ version })`; a
    notice for another version goes (`available` → `current`): its release
    was withdrawn or replaced by one the device already holds.
  - `openRegistrationGate` (FR-003) — see Registration.
  - Also: `start` (`started({ isSupported })`), `connection`
    (`NETWORK_ONLINE` → `connectionChanged`), `dismissedElsewhere`,
    `passOnReload` (`reloadClicked` → `TabChannel.requestSwitch()`) and
    `followOtherTabs` (`switchRequested$`, `unrecoverable$` →
    `switchRequested`); `switchWhenIdle` reloads once
    (`UPDATE_CHECK_INTERVAL_MS` = 1 h) _(T653, 2026-12-06)_.
- `selectUpdateBlocked` (FR-015) = `selectGestureActive` (annotations) ∨
  `selectSuggestionsInUse` (search: open and used — `historyActions.suggestionsUsed`
  from the search box's `panelUsed` on typing, `optionActivated` or a pointer
  over an option; changed 2026-12-06) ∨ `selectViewerOpen` (annotations:
  `viewerOpened` → `viewerClosed`, dispatched by `openViewer` when the
  dialog closes; QA 2026-12-06 SPEC-GAP, owner "Waits until the viewer is
  closed") ∨ `selectIsSubmitting` (account) ∨
  `selectInboxWaiting` (sync), each read through its domain's `index.ts`.
  The selectors the shell reads (`selectIsOfflineIndicatorShown`,
  `selectUpdateNotice`, sync's two) tolerate an absent feature state;
  `selectUpdateBlocked` is read only by the platform effects in the lazy
  parent, where all four states are registered _(T650, 2026-12-06)_.
- Actions (`platform.actions.ts`): `started({ isSupported })`,
  `connectionChanged`, `versionReady`, `versionAlreadyDismissed`,
  `noticeDismissed`, `noticeDismissedElsewhere`, `reloadClicked`,
  `switchRequested({ reason })`.

#### Clearing — FR-025

`clearSavedContent` — on the session ends that make sync remove the
account's copy: `accountActions.signedOut` (online or offline),
`accountDeleted({ way: 'password' })`, `sessionLost({ reason:
'account-deleted' })` and `sessionAbsent` with `account-deleted`,
`signed-out-elsewhere` or `deleted-elsewhere` → `OfflineStore.clear()`,
which revokes every object URL through `removed`. A deletion confirmed with
the email keeps the device's data (accounts FR-016) and so its saved
content. A clear that answers `false` is logged with its trigger and owed
under `nasa-search.offline.clear-owed.v1`; `clearOwedSavedContent` clears
it at the next start _(review, 2026-12-06)_.

#### Components (`features/platform/components/`)

| Component           | Where                                                     | FR     |
| ------------------- | --------------------------------------------------------- | ------ |
| `offline-indicator` | header, through `offline-status`                          | FR-019 |
| `update-notice`     | bottom of the window, over the page, through `update-bar` | FR-014 |
| `app-version`       | footer line "Version <id> · <date>"                       | FR-018 |

The three presentational components are reached by the shell through two
small containers, `offline-status` and `update-bar`, which read the store
themselves like sync's indicator, and `app-version` takes `APP_VERSION`
from the shell. All three sit in `@defer (when accountHeader().status !==
'checking')` blocks — the trigger the shell already pays for (`on idle`
cost about 2 kB more of `main`) — so none of the platform domain reaches the
initial bundle; `main` grew 419.3 → 422.2 kB raw with T605–T657
_(T657, 2026-12-06)_.

The shell places `update-bar` fixed at the bottom of the window, over the
page, under the dialogs' layer _(QA 2026-12-06 re-test BUG 2)_: a bar that
appeared under the header pushed the search field down under the
suggestions that the start-up focus had opened, so a click on the field
picked a suggestion. Floating, it moves nothing (CLS 0, as prerender
FR-009 promises); reserving its height under the header would have cost
every page a blank row, and moving the suggestions with the field would
still have shifted the page. So that the bar hides nothing either _(QA
2026-12-06 re-test 2, FR-018: it covered the footer's version line)_,
`update-bar` also renders an invisible, `inert` copy of the notice in the
page's flow, at its very end: the page can always scroll clear of the
bar, and the room appears below the footer, where it moves nothing on
screen. While the bar is up, a `ResizeObserver` keeps the document's
`scroll-padding-bottom` at the bar's height, so what focus or a link
scrolls into view never lands under it.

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
├── ngsw-config.json                                   # new — index /index.csr.html; FR-001, FR-002, FR-004
├── angular.json                                       # production: serviceWorker, index.preloadInitial
├── package.json                                       # @angular/service-worker, fake-indexeddb (dev); build → scripts/build.mts … ngsw-config; test:e2e:pwa
├── scripts/{build,app-build}.mts                      # new — ng build --define APP_BUILD (FR-018)
├── eslint.config.mjs                                  # platform zone; FR-029 rule
├── scripts/eslint-rules.spec.mts                      # new — FR-029 and platform-zone fixtures (node:test)
├── playwright.pwa.config.ts                           # new — Chromium suite; Firefox and WebKit: offline start
├── playwright.prebuilt.config.ts                      # serviceWorkers: 'block'
├── scripts/ngsw-unhashed-pages.mts                    # last build step — the pages leave ngsw.json's hash table (2026-12-07)
├── e2e/pwa/{build-pair,serve-builds}.mts              # new — builds A and B; node:http on localhost:4500; /__html/netlify
├── e2e/pwa/pwa.ts                                     # new — helpers (one complete visit, proxy mock, store reads)
├── e2e/pwa/*.pwa-spec.ts                              # new — see Verification
├── e2e/fixtures/nasa.ts                               # mockNasa takes a page or a context
└── src/
    ├── test-setup.ts                                  # fake-indexeddb/auto
    └── app/
        ├── app.config.ts                              # provideServiceWorker + SwRegistrationOptions
        ├── app.routes.ts                              # + PLATFORM_PROVIDERS
        ├── app.component.{ts,html}                    # indicator, notice, version footer
        ├── core/
        │   ├── config/{offline-config,app-version}.token.ts
        │   ├── lifecycle/online.token.ts              # + NETWORK_ONLINE_NOW
        │   ├── http/retry.interceptor.ts              # no retry offline
        │   ├── storage/browser-storage.ts             # + freeze()
        │   ├── pwa/{sw-registration-gate,sw-registration}.ts
        │   └── offline/{offline-db,offline-store,offline-images,offline.models}.ts
        ├── features/
        │   ├── search/
        │   │   ├── data/{saved-results,saved-results.schemas,saved-ago}.ts
        │   │   ├── data/nasa-images.api.ts            # fetchedAt
        │   │   ├── state/search.{actions,reducer,selectors,effects}.ts
        │   │   ├── state/history.effects.ts           # remember savedBatchLoaded
        │   │   ├── pages/search/search.page.{ts,html}
        │   │   └── components/{result-row,list-tail}/…
        │   ├── annotations/
        │   │   ├── state/annotations.{actions,reducer,selectors,effects}.ts
        │   │   └── components/polygon-editor-dialog/…
        │   ├── account/
        │   │   ├── data/{pending-sign-out,account-messages,account.api}.ts  # account.api: signOutOwed
        │   │   ├── state/account.{effects,selectors}.ts
        │   │   └── index.ts                           # + selectIsSubmitting
        │   ├── sync/index.ts                          # + selectInboxWaiting, selectIsIndicatorShown
        │   └── platform/                              # new domain
        │       ├── data/{app-updates,tab-channel,platform-storage}.ts
        │       ├── state/platform.{actions,reducer,selectors,effects}.ts
        │       ├── components/{offline-indicator,update-notice,app-version}/…
        │       ├── components/{offline-status,update-bar}/…   # the shell's containers
        │       └── index.ts                           # PLATFORM_PROVIDERS, components
apps/api/                                              # Q2 — saving only
├── src/modules/image-assets/
│   ├── image-assets.{module,controller,service,schemas,errors,constants,openapi}.ts
│   ├── nasa-asset-source.ts                           # the upstream fetch, faked in unit tests
│   ├── image-asset-limiter.ts                         # per-IP saves per minute
│   └── index.ts
├── src/app.module.ts                                  # + ImageAssetsModule
├── src/common/interceptors/response.interceptor.ts    # StreamableFile passes unwrapped
├── src/config/{env.schema,app.config}.ts              # IMAGE_ASSETS_* (below)
└── test/image-assets.e2e-spec.ts
```

Every new or changed `.ts` file with logic has its `.spec.ts` beside it.

## Configuration

| Variable / setting                  | App | Description                                                                                                                                                  | Required | Default                                           |
| ----------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ------------------------------------------------- |
| `OFFLINE_CONFIG`                    | web | limit, phrases kept, max age, proxy base, IndexedDB open wait, image download timeout (token)                                                                | —        | 50 MB, 20, 7 d, `/api/v1/image-assets`, 3 s, 20 s |
| `APP_BUILD` (`--define`)            | web | build id and time, set by `scripts/build.mts`                                                                                                                | no       | `dev`                                             |
| `IMAGE_ASSETS_TIMEOUT_MS`           | api | upstream timeout for one image (1–60 000 ms)                                                                                                                 | no       | `15000`                                           |
| `IMAGE_ASSETS_MAX_BYTES`            | api | largest image passed through (1 KB–50 MB)                                                                                                                    | no       | `20971520` (20 MB)                                |
| `IMAGE_ASSETS_PER_MINUTE`           | api | image saves one IP may make per minute (1–100 000)                                                                                                           | no       | `120`                                             |
| `IMAGE_ASSETS_MAX_IN_FLIGHT`        | api | image fetches in flight from all IPs (1–256): with the 20 MB cap, at most 320 MB buffered and 16 upstream sockets                                            | no       | `16`                                              |
| `IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP` | api | image fetches in flight for one IP (1–32): one device saving thumbnails as they show, with room for a second tab; four IPs are needed to fill the global cap | no       | `4`                                               |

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
  version shows the notice again. _QA 2026-12-06 BUG 3:_ when the later
  release is a version the device already holds (a withdrawn release, A
  again after B), the worker finds nothing new and keeps B as its newest;
  the notice for B goes (`versionServed`), so the tab stays on A. A tab
  opened meanwhile still starts on B (ngsw `assignVersion`, FR-014) and
  the others follow it; once no tab runs A the worker drops it, the next
  check downloads A again as new, and the notice offers it. Making the
  worker take A back at once would need a different worker (ADR-0010).
- **Update download fails** — `VERSION_INSTALLATION_FAILED` is logged and
  the old version keeps running. The next check tries again.
- **Broken cached version** (`unrecoverable`) — switch when idle, with the
  same gate as Reload.
- **A stale tab** (FR-016) — it freezes `localStorage` writes the moment it
  hears of a newer build, down to compare-and-set (see «Freeze»): what the
  user finishes while it waits is still stored when the newer build has
  not written that key. Its IndexedDB connection closes on
  `versionchange`. Its sync leader lock is released by the reload.
  **Residual race** _(review, 2026-12-06)_: "the moment it hears" is not
  the moment the new build starts. Between the new tab's first write and
  the old tab's freeze — the `BroadcastChannel` message's delivery, a few
  milliseconds, or the `storage` event where there is no channel — the old
  tab can still write once: a history or polygon change already debounced,
  or a sync meta write. Such a write is in the old format, which every
  build reads (FR-017: data is upgraded, never dropped), and the new tab's
  next write of the same key replaces it; it is not prevented, only
  bounded to that window. Closing it would take a lock or a version stamp
  on every key — not done. The compare and the set are two calls, not one
  across tabs: a write by the newer build between them is overwritten once,
  the same bounded window.
- **IndexedDB unavailable or refusing** (private mode, quota) — the store
  answers "not saved", and the app runs as if nothing were offered for
  offline use, with no error shown (FR-027).
- **Shared computer** — every sign-out clears the store (FR-025). Object
  URLs are revoked. Saved content never includes `/api` responses
  (FR-023).
- **Image proxy (Q2)** — not an open proxy: the client sends only a NASA
  id and a file name, the origin comes from the allow-list constant, and
  the built URL is re-checked; no redirects, no cookies or client headers
  forwarded, three image types, size cap, timeout, general throttle plus
  its own per-IP limit. The logs carry the NASA id and status, never
  headers. Saving works only where the API runs; without it nothing is
  saved and nothing breaks (FR-027).
- **Q1 behaviours now in the spec** — a new tab opened next to an old one
  starts on the newest version, and the old tabs follow it once idle
  (FR-014, FR-016); the worker's own check on navigation is attempted
  offline and fails on the device, while the app's own checks are skipped
  offline (FR-013). Both are covered in the PWA e2e.
- **Interplay with other branches** (re-checked at T690, 2026-12-06) —
  `perf/lcp-waterfall` is on `main`: the viewer opens through
  `LazyDialog`, and the viewer's saved picture works with it. Prerender is
  on `main`: its prebuilt `index.html`, `search/index.html` and
  `privacy/index.html` are listed in `ngsw-config.json`, navigations are
  answered with `index.csr.html`, `index.preloadInitial` is on, its
  post-build steps run before the worker manifest is regenerated, and its
  prebuilt-page suite stays green with workers blocked. Prerender's
  autofocused field suggests at start when there is a history, and an open
  suggestion list holds a version switch back (FR-015) — a tab left alone
  that way does not switch until the list closes (Known issues).

## Verification

- **Unit** (Vitest, test names carry the FR):
  - `offline-store.spec.ts` (`fake-indexeddb`): FR-026 budget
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
- **API unit**: `image-assets.service.spec.ts` with a fake
  `NasaAssetSource` — allow-list and re-check of the built URL, every
  error code, size cut-off with and without `Content-Length`, type check;
  `image-asset-limiter.spec.ts`; `image-assets.schemas.spec.ts`;
  `response.interceptor.spec.ts` (`StreamableFile` passes through); env
  schema for the three variables.
- **API e2e** (`test/image-assets.e2e-spec.ts`, supertest, upstream
  replaced at `NasaAssetSource`): 200 with type, length and headers; 422
  with `details`; 404; 413; 429 (own limit, `Retry-After`); 502 on a
  redirect, a 5xx and a non-image type; 504; the error envelope shape;
  Swagger lists the route.
- **PWA e2e** (`pnpm --filter web test:e2e:pwa`, production builds A and B
  served by `serve-builds.mjs`; outside `pnpm verify` because of the two
  builds, and run in T685):
  - SC-001 / FR-001 / FR-004: a repeat visit makes zero requests for app
    files.
  - FR-002: go offline, then open `/account/sign-in` and `/privacy`.
  - SC-003: offline start within 2 s, 20 attempts with restarts — in
    Chromium, Firefox and WebKit (persistent profiles, the server down).
  - User Story 2 scenarios 1–6 and SC-004 / SC-005 (a saved image with its
    polygons).
  - User Story 3 scenarios 1, 2, 3 and 6 with build B (two pages).
  - User Story 5 and SC-009 (the existing sync mocks).
  - SC-010: after sign-in, sync and sign-out, Cache Storage and IndexedDB
    hold no `/api` URL and the store is empty.
  - User Story 6 against the real 50 MB budget, with 9 MB images through
    the mocked proxy (no test hook in a production build) _(T684)_.
  - FR-030: after the page closes, the mocks see no request.
  - Production 2026-12-07 (`injected-html.pwa-spec.ts`), with every HTML
    answer ending in a Netlify-like badge that changes per answer
    (`/__html/netlify`): the worker is `NORMAL` after one visit and the
    app starts with the server down (Chromium, Firefox, WebKit); build B
    installs and an offline tab starts on B; a repeat visit makes the
    worker fetch no page, and B's arrival leaves A's cached page A's.
  - First step (T680), answered: in **Chromium** `context.route` sees the
    worker's requests (NASA, `/api`), so the whole suite runs there; but
    `context.setOffline` does not stop a request a route answers, so a
    test that is offline also makes the account and sync mocks refuse
    (`failAll(0)`). In **Firefox**
    neither holds — routes miss the worker's requests (a search reached
    the real NASA API) and offline emulation refuses even a navigation the
    worker would answer — so Firefox runs only the offline start, with the
    server's `/__build/down` dropping every request; the rest of Firefox
    is the manual matrix (T698). `e2e/pwa/serve-builds.mts` serves
    `dist/pwa/{a,b}` over plain HTTP on `localhost:4500` (a secure context,
    no certificate), switched by `/__build/{a,b,down}`; with `API_PROXY_TARGET` set it forwards `/api/*` to the real API unchanged (for the black-box QA, owner 2026-12-06), otherwise `/api/*` answers 503 and `down` drops it too;
    `e2e/pwa/build-pair.mts` makes both builds _(T680, 2026-12-06)_.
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
  CORS on assets — the root of Q2),
  [ADR-0010](../../../adr/0010-angular-service-worker-over-own-worker-and-workbox.md)
  (service worker, Q1),
  [ADR-0011](../../../adr/0011-saved-content-in-indexeddb-through-own-wrapper.md)
  (saved content, Q4),
  [ADR-0012](../../../adr/0012-same-origin-image-proxy-for-saving-nasa-assets.md)
  (image proxy for saving, Q2).
- Wraps: `search/typeahead-results`, `search/query-history`,
  `annotations/polygon-editor`, `auth/accounts`, `sync/user-data`.
