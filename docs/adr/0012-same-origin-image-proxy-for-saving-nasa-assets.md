---
id: ADR-0012
title: Same-origin image proxy for saving NASA assets
status: Accepted
date: 2026-12-05
deciders: ['@reddnick']
---

# ADR-0012: Same-Origin Image Proxy for Saving NASA Assets

## Context

`platform/pwa` saves NASA images for offline use and must count their
bytes against a 50 MB limit (FR-011, FR-026). To read an image from
another origin, the app needs `Access-Control-Allow-Origin` on it. On
2026-12-05 only 8 of 26 asset URLs from `images-assets.nasa.gov` (thumb,
small and medium of 12 "moon" results) carried that header. CloudFront
caches the answer without `Vary: Origin`, so the header depends on
whichever request filled the edge cache, and a query string does not
change the cache key. ADR-0003 and `HANDOFF.md` → Environment traps
already note that the assets lack CORS. An opaque copy hides its size,
and browsers count each one as about 7 MB of quota. The spec's Out of
Scope ruled out an image proxy. Owner, 2026-12-05: "A proxy in the API
for saving (Recommended)" (`HANDOFF.md` → Decisions).

## Decision

`apps/api` gains one route, `GET /api/v1/image-assets/:nasaId/:fileName`.
It fetches a NASA asset and returns it same-origin, and the web app uses
it **only to save** an image; showing images online is unchanged.

The client sends only a NASA id and a file name. The origin comes from
the `NASA_ASSET_ORIGINS` allow-list constant (today only
`https://images-assets.nasa.gov`). The service builds the URL and checks
it again: the origin must be in the list and the path must be exactly
`/image/<nasaId>/<fileName>`. Redirects are refused, no cookies or client
headers are forwarded, and only `image/jpeg`, `image/png` and `image/gif`
pass. A timeout (`IMAGE_ASSETS_TIMEOUT_MS`) and a size cap
(`IMAGE_ASSETS_MAX_BYTES`, checked with and without `Content-Length`)
bound each fetch. The general per-IP throttle applies, plus the route's
own limit, `IMAGE_ASSETS_PER_MINUTE`. Errors use stable codes:
`image-assets.not-found`, `.too-large`, `.too-many-requests`,
`.upstream-failed`, `.upstream-timeout`, plus `validation.failed`. The
`200` answer is a `StreamableFile` that `ResponseInterceptor` passes
unwrapped — the API's one binary route. The spec's Out of Scope line and
its Assumptions are "changed 2026-12-05".

## Consequences

- ✅ Every saved image is same-origin, so its size is known, the 50 MB
  limit can be enforced, and FR-006, FR-011 and SC-004/SC-005 hold in
  full.
- ✅ Online display, its performance and its `NgOptimizedImage` path are
  untouched. The proxy sits on the saving path only.
- ⚠️ A saved image is downloaded twice: once by `<img>` to show it, once
  through the API to save it.
- ⚠️ Saving works only where the API runs. Without it nothing is saved
  and nothing breaks (FR-027), but a web-only deployment has no offline
  images.
- ⚠️ The `{ data }` envelope is no longer universal. Binary answers are a
  documented exception in the interceptor and in Swagger.
- 💸 Attack surface: the route fetches on the server's behalf. The
  allow-list, the URL re-check and the refused redirects must stay
  intact. A new NASA asset host means a code change and a review, by
  design.
- 💸 Bandwidth and memory on the API: up to `IMAGE_ASSETS_MAX_BYTES` is
  buffered per request before answering. _(Changed 2026-12-05, review of
  `feat/platform-pwa`: the throttles alone bounded only the rate, so one
  source could run its minute's quota at once.)_ The fetches in flight are
  now capped — `IMAGE_ASSETS_MAX_IN_FLIGHT` (16) in all and
  `IMAGE_ASSETS_MAX_IN_FLIGHT_PER_IP` (4) per source, answered `429
image-assets.too-many-in-flight` — and a client that disconnects aborts
  its fetch, so the worst case is 16 × 20 MB = 320 MB and 16 upstream
  sockets. Four sources together can still hold every slot and delay
  others' saves by seconds; saving is optional (FR-027), so that is
  accepted. The limits need tuning once the app is deployed (deployment
  is postponed).
- 💸 A new module to keep — unit and e2e tests, an upstream fake
  (`NasaAssetSource`) — for an extra beyond tier 1.

## Alternatives considered

- **Save only what arrives with CORS** — rejected: about two thirds of
  images would never be saved, so FR-006, FR-011, SC-004 and SC-005 would
  hold only by chance.
- **Store opaque responses, served by a worker of our own** — rejected:
  sizes cannot be measured, so FR-026 cannot be enforced. The quota
  padding fills the space after about 7 images, and it needs our own
  worker, against ADR-0010.
- **No image saving** — rejected: offline, the viewer and the editor would
  have nothing to show, and FR-006, FR-011, FR-012 and FR-028 would leave
  the spec.
- **Proxy for display as well** — rejected: it would change how every
  image is shown online and put the API on the critical path of the
  results list. The spec keeps that a separate extra.

## Referenced by

- `docs/specs/platform/pwa/spec.md` (Out of Scope and Assumptions,
  changed 2026-12-05; FR-011)
- `docs/specs/platform/pwa/plan.md` («Decisions» Q2, «API contract»)
- `docs/specs/platform/pwa/tasks.md` (T602, T612, T670–T678)
