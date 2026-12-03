---
id: ADR-0003
title: NASA Images Over Other Public APIs
status: Accepted
date: 2026-12-03
deciders: ['@reddnick']
---

# ADR-0003: NASA Images Over Other Public APIs

## Context

The owner's assignment leaves the data source open: any public API that
supports text-based queries (`search/typeahead-results`). The features built on it narrow the choice:
the web app calls the source directly with no backend in front (decision
2026-12-03), so the source must need no secret key and must allow
cross-origin requests; the list needs a total count and page-based
batches; every row needs a thumbnail and the viewer needs a larger image
with known pixel dimensions so polygons can be kept proportional. The
source also has to survive a reviewer typing quickly for an afternoon
without hitting a quota. Four candidates were probed on 2026-12-03.

## Decision

The data source is the NASA Image and Video Library
(`https://images-api.nasa.gov`, assets on `https://images-assets.nasa.gov`).

Searches go to `GET /search?q=…&media_type=image&page=…&page_size=50`. The
answer carries `total_hits`, and every item carries a `preview` thumbnail
and one or more sized variants (`~small`, `~medium`, `~large`, `~orig`)
with `width`/`height` on almost all of them. No key, `Access-Control-Allow-
Origin: *`, `Cache-Control: public, max-age=300` on search responses, no
rate-limit headers observed. The web app parses every response with a Zod
schema and picks the viewer image by a fixed preference order so the same
image always has the same reference size.

## Consequences

- ✅ No credentials, so no backend proxy and nothing secret in the bundle;
  the candidate-level scope stays a pure Angular app.
- ✅ Totals and page-based batches map one-to-one onto the spec's batch
  pagination; the browse cap (10 000) is a known number, not a surprise.
- ✅ Image dimensions arrive with the search result, so the viewer reserves
  its area before loading and polygons have a stable pixel frame.
- ⚠️ Image assets send no CORS header: drawing them into a canvas taints
  it. The viewer shows the photo as `<img>` with a transparent canvas on
  top; exporting an annotated PNG needs a proxy (a later feature).
- ⚠️ `~medium` exists for only ~14 % of items; the mapper falls through
  `medium → large → small → orig`, and `orig` can exceed 8 000 px.
- ⚠️ Some `href`s contain spaces and must be `encodeURI`-ed; one in a
  hundred items has no dimensions, so the viewer needs a 4:3 fallback.
- 💸 Rate limits are undocumented; if they appear, the retry interceptor's
  429 handling is the only defence.
- 💸 The catalogue is space photography only; a reviewer who expects
  generic images needs a sentence in the README.
- 💸 No suggestion endpoint, so query suggestions are entirely local.

## Alternatives considered

- **Art Institute of Chicago (`api.artic.edu`)** — rejected: on
  2026-12-03 the API answered `403` with a Cloudflare challenge page to
  plain requests; a source that may block the reviewer is not acceptable.
- **Openverse (`api.openverse.org`)** — rejected: anonymous access is
  capped at 100 requests/min and 1 000/day; a typeahead session can
  exhaust the daily quota, and raising it needs registration.
- **Unsplash / Pexels** — rejected: both need an API key; shipping it in
  the bundle is a leak, hiding it needs the backend the candidate scope
  does not have.

## Referenced by

- `docs/specs/search/typeahead-results/spec.md` (Assumptions),
  `docs/specs/search/typeahead-results/plan.md` (API contract)
- `docs/specs/annotations/polygon-editor/spec.md` and `plan.md` (image frame, no CORS on assets)
- `HANDOFF.md` → Environment traps (CORS, cap, spaces, variants)
