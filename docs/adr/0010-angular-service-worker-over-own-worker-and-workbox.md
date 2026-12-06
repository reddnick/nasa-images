---
id: ADR-0010
title: Angular service worker over our own worker and Workbox
status: Accepted
date: 2026-12-05
deciders: ['@reddnick']
---

# ADR-0010: Angular Service Worker Over Our Own Worker and Workbox

## Context

`platform/pwa` needs a service worker that keeps the whole app on the
device after one visit, including lazy chunks never opened (FR-001,
FR-002). It must also bring a new version without ever running half of
the old one and half of the new (FR-013–FR-016). Nothing of the kind
exists yet: `apps/web` is built by `@angular/build:application` with no
worker, and `@angular/service-worker` is not installed. The spec's update
rules are strict: the version is applied only on "Reload", and a
dismissed version is applied at the next start. A first-party worker
cannot meet them to the letter. Owner, 2026-12-05: "Angular SW
(Recommended)" (`HANDOFF.md` → Decisions).

## Decision

`apps/web` uses the Angular service worker, `@angular/service-worker`
22.3.2, enabled only in production builds through `ngsw-config.json`.

`ng build` writes `ngsw.json` with a content hash of every built file
(since 2026-12-07 every file but the HTML pages — see Consequences).
One `prefetch` asset group holds every JS and CSS file, `index.html`,
`favicon.ico` and `/media/**`. There are no `dataGroups`, so NASA and
`/api` responses are never cached by the worker (FR-004, FR-010, FR-023).
There is no web app manifest, so no browser offers installation. The
worker registers through a `SwRegistrationOptions` factory whose strategy
waits for a gate. The gate opens once the search page is usable and no
search is in flight (FR-003). `SwUpdate` is wrapped by one class,
`AppUpdates`, in `features/platform`. The notice, dismissal, busy gate,
cross-tab switch and storage freeze are built on top of it with NgRx
(ADR-0002). Two built-in behaviours of the worker are accepted into the
spec instead of being worked around, both marked "changed 2026-12-05":

- FR-014: a new tab opened next to an old one starts on the newest
  downloaded version (`assignVersion` in `ngsw-worker.js`), and the old
  tabs follow once idle (FR-016).
- FR-013: the worker's own check on each navigation is attempted even
  offline; there it fails on the device and sends nothing.

## Consequences

- ✅ No build step of our own: the CLI hashes the files, writes the
  manifest and copies the worker. The list of cached files cannot drift
  from the build. _(2026-12-07: one small step now follows it —
  `scripts/ngsw-unhashed-pages.mts` drops the pages' hashes; the file
  list is still the CLI's.)_
- ✅ The worker keeps the previous version's files for tabs still running
  it, so a lazy chunk of the old version never 404s after a deployment.
- ✅ `SwUpdate` gives typed events (`VERSION_READY`,
  `VERSION_INSTALLATION_FAILED`, `unrecoverable`), which are easy to fake
  in unit tests.
- ⚠️ The update lifecycle is the worker's, not ours. The two behaviours
  above are written into FR-013 and FR-014. Anything stricter would need
  a different worker.
- ⚠️ The worker answers every same-scope and cross-origin `GET`,
  including every NASA search and `/api` call: one more hop, and an abort
  must travel through it. It cannot be told to step aside for one host:
  NASA rejects the `ngsw-bypass` query parameter with `400`, and a custom
  header would trigger a CORS preflight.
- ⚠️ The worker's code cannot be extended. Its fetch handler calls
  `respondWith` for every `GET`, so a second handler cannot serve saved
  images. Saved images therefore reach `<img>` through object URLs
  (ADR-0011), and `NgOptimizedImage` cannot be used for them (NG02952).
- 💸 Tests: the worker runs only in production builds. The PWA e2e needs
  two production builds and a static server, so it runs outside
  `pnpm verify`. Whether Playwright can route requests made by the worker
  must be checked first (T680).
- 💸 Lock-in to Angular's manifest format and version hashes. A version
  shown to the user needs a build id of our own (`APP_BUILD`, FR-018).
- 💸 Two versions share one browser profile for a moment. The worker
  hands a new tab the newest version while old tabs run on; the app
  freezes an old tab's `localStorage` writes once it hears of the newer
  build (FR-016), but a write the old tab makes before that message
  arrives — milliseconds over `BroadcastChannel`, longer through the
  `storage` event — still lands, in the old format. Every build reads the
  older format (FR-017), so the cost is one possibly stale value until the
  next write, not lost data (plan «Edge cases», review 2026-12-06).
- ⚠️ A failed install leaves the worker degraded _(QA 2026-12-06 BUGs 8, 9;
  owner: "Accept into the spec")_: after an update that fails half-way, or
  a first visit that stops part-way, `ngsw-worker.js` enters
  `EXISTING_CLIENTS_ONLY` (`versionFailed`, `checkForUpdate`) and sends
  every new navigation to the network; offline it answers its own blank
  `504` (`safeFetch`) instead of the cached app or the browser's offline
  page. Nothing in `ngsw-config.json` or the registration controls it, and
  the worker never re-tries by itself. The app ends it (QA re-test,
  2026-12-06): online, it reads `ngsw/state` and, when degraded, registers
  the same script under another address, so the browser starts a fresh
  instance — the worker's code stays untouched. Until the app is next
  opened online, a new tab offline can still be blank; the spec's edge
  cases say so (changed 2026-12-06).
- ⚠️ The host may append to HTML _(production 2026-12-07)_: Netlify's
  free plan adds its badge after `</html>` on every HTML answer, so the
  pages never matched `ngsw.json` and every install failed ("Hash
  mismatch", `EXISTING_CLIENTS_ONLY`). The worker is still Angular's,
  untouched; the build's last step takes the pages out of the hash table
  (they stay prefetched with the version), and HTML is served
  `no-cache, max-age=31536000` so the worker never revalidates a page
  into an older version (plan «Service worker»). Cost: a page is no
  longer checked, so a deployment caught half-way can pair a page with
  another build's scripts in one version (rare; the next version fixes
  it); and the build step below is now ours.
- ⚠️ A rollback to a version the device still holds is not taken at once
  _(QA 2026-12-06 BUG 3; owner: "Accept into the edge case")_: the
  worker's check finds nothing new and keeps the withdrawn version as its
  newest, so a new tab starts on it until the old one is downloaded again.
  The app takes the withdrawn version's notice away (`versionServed`); a
  production rollback publishes a new build of the old code.
- 💸 Operations: a broken deployment is undone by serving Angular's
  `safety-worker.js` in place of `ngsw-worker.js`. The worker's state is
  read at `/ngsw/state`. Both are new things to know.

## Alternatives considered

- **Our own worker** (TypeScript, bundled after `ng build`, our own file
  list) — rejected: it would meet FR-013 and FR-014 to the letter through
  the browser's own lifecycle. But we would own the precache manifest,
  version clean-up and every edge of the update flow, and the tests for
  all of it.
- **Workbox `injectManifest`** — rejected: like our own worker, with the
  caching done by the library. That means three new packages and a step
  after the build, from a library whose upkeep has slowed since 2024.

## Referenced by

- `docs/specs/platform/pwa/spec.md` (FR-013, FR-014, changed 2026-12-05)
- `docs/specs/platform/pwa/plan.md` («Decisions» Q1, «Service worker»,
  «Platform › Updates»)
- `docs/specs/platform/pwa/tasks.md` (T600, T605, T651, T653, T658, T680)
