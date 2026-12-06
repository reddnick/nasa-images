---
spec: ./spec.md
tasks: ./tasks.md
status: Draft
owner: '@reddnick'
created: 2026-12-06
updated: 2026-12-06
related-adrs: []
---

# Plan: Annotated Images

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Owner questions

Real choices the code leaves open. Each blocks `Approved`; the answer goes
to `handoff/decisions.md` and into the section it names. The rest of this
plan is written for the recommended option and says where another answer
would change it.

- **[OWNER: Q1] How an annotated image's thumbnail and larger image are
  found.** An annotated image keeps only its id, frame and optional title
  (`persistedImageSchema`, `imageRecordSchema`, `sync_images`); the viewer
  opens from a `SearchResult`, which carries the URLs.
  - (A) **Look up by id on demand**: the library's search by `nasa_id`
    returns the item with its links, mapped by the existing
    `toSearchResult`. No contract, data or API change; needs the network.
  - (B) **Store the asset addresses with the image**: optional
    `thumbnailUrl` / `imageUrl` (+ aspect) on `persistedImageSchema` and
    `imageRecordSchema`, a `sync_images` migration (`0002`), the
    repository and the wire format; images saved before, and images from
    another device that predates the change, still need (A) once, then a
    back-fill that is synced as image changes.
  - (C) **Derive from the id** by the library's file naming
    (`…/image/<id>/<id>~thumb.jpg`): no request, but the naming is a
    convention, not a contract — the mapper prefers the `preview` link for
    that reason — and the larger image's size variant is not knowable.
  - **Recommended: A.** It changes no shared data, works the same for old
    records and other devices, and the spec's thumbnails need the network
    anyway (`platform/pwa` FR-011 saves thumbnails only for shown rows).
- **[OWNER: Q2] Whether a title fetched for an untitled image is kept.**
  - (A) **Shown only**: after a reload or offline the item is "Untitled
    image" again until fetched.
  - (B) **Kept and synced**: the fetched title is written to the annotated
    image as an image change through the existing title path
    (`frameMeasured` / sync FR-007), so other devices, offline use and the
    sync messages have it. One image record per untitled image is sent,
    without a gesture of the user.
  - (C) **Kept on this device only**, never sent: the device and the
    account disagree on the title.
  - **Recommended: B.** The title is the library's, not the user's, so a
    later write cannot lose user work, and it ends "Untitled image" for
    good on every device.
- **[OWNER: Q3] How many lookups at once, and how long they are
  remembered** (only with Q1 A or B for old records).
  - (A) **Visible items only, at most 4 at once, remembered for the
    session** (in state and the 5-minute HTTP cache); a failed lookup is
    tried again the next time the item is shown.
  - (B) **As A, plus remembered on the device across reloads** (a small
    local cache of id → thumbnail, image, title), cleared on sign-out with
    the account's data (`platform/pwa` FR-025).
  - (C) **Every annotated image looked up when the panel opens.**
  - **Recommended: A.** FR-010 already bounds the work to what is visible;
    with Q2 B titles survive reloads anyway; a device cache is one more
    store to clear on sign-out. 500 images under C would be 500 requests
    per opening.
- **[OWNER: Q4] Where the control and panel live, given the domain
  rules.** `search` may import no other domain; `annotations` already
  imports `search/index.ts` (`eslint.config.mjs` zones).
  - (A) **Annotations owns them; the search page renders a slot**: a token
    in `core/` names "the component beside Clear history"; `app.routes.ts`
    provides it with the annotations component; the search page renders
    it with `NgComponentOutlet`. No new domain dependency.
  - (B) **Let `search` import `annotations/index.ts`**: two domains that
    depend on each other; the lint zone changes.
  - (C) **Move the field's row out of the search page** into a container
    the shell composes from both domains.
  - **Recommended: A** (an ADR, "search page slot filled by the route",
    once answered).

## Summary

The images control and panel are an annotations-domain container on the
search page's field row (FR-001–FR-005, FR-020–FR-023; Q4 A). The list is
a memoised selector over the polygons already in the annotations store —
grouped by image, ordered by the latest `changedAt`, ties by title
(FR-006, FR-009, FR-011, FR-017). Thumbnails and titles come from a
library lookup by id for the items near the visible part, at most 4 at
once (FR-007, FR-008, FR-010; Q1 A, Q3 A), and a fetched title is written
back through the existing title path (Q2 B). Choosing an item opens the
existing viewer at once with the stored frame and resolves its picture from
the lookup online or the saved copy offline (FR-012–FR-016, FR-019); the
panel stays open beneath it (FR-015). The control is plain markup, drawn
in the prebuilt page; the panel's code is deferred so it never reaches the
first page (FR-024, FR-025). No persisted shape, contract, API endpoint or
migration changes under the recommended answers. The same branch removes
the hint sentence (typeahead FR-018, prerender FR-001), § Hint sentence.

## Data model

Nothing persisted changes (Q1 A, Q2 B). The stored Annotated Image stays
`{ id, frameWidth, frameHeight, title? }`; Polygon stays as is, its
`changedAt` gives the order. _(Q1 B would add optional `thumbnailUrl`,
`imageUrl`, `imageAspect` to `persistedImageSchema` and `imageRecordSchema`
in `packages/contracts`, columns and a `0002` migration on `sync_images`,
and the repository's `putImage` / `storedImageOf`.)_

New in the annotations state (memory only):

### `lookups` — one per looked-up image id

| Field     | Type                                                                                                                                                                      | FR                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `imageId` | NASA `nasa_id`                                                                                                                                                            | FR-007                 |
| `state`   | `{ status: 'loading' }` · `{ status: 'found'; result: SearchResult }` · `{ status: 'missing' }` (the library has no such image) · `{ status: 'failed'; error: AppError }` | FR-007, FR-008, FR-016 |

### `imagesPanel`

| Field             | Type                        | FR                                    |
| ----------------- | --------------------------- | ------------------------------------- |
| `isOpen`          | `boolean`                   | FR-004                                |
| `savedOfflineIds` | `readonly string[] \| null` | FR-019 (null: not known yet / online) |

### `AnnotatedImageItem` (view model, derived — never stored)

| Field             | Source                                                         | FR     |
| ----------------- | -------------------------------------------------------------- | ------ |
| `id`              | the image id                                                   | FR-006 |
| `title`           | stored title, else the lookup's title, else `"Untitled image"` | FR-008 |
| `polygonCount`    | polygons of the image                                          | FR-007 |
| `changedAt`       | max `changedAt` of its current polygons                        | FR-006 |
| `thumbnailUrl`    | the lookup's `thumbnailUrl`, `null` until found / when none    | FR-007 |
| `needsConnection` | offline and `id` not in `savedOfflineIds`                      | FR-019 |

Panel view state (one union, FR-009):
`{ status: 'loading' } | { status: 'empty' } | { status: 'ready'; items: readonly AnnotatedImageItem[] }`
— `loading` while `hydrated` is false (the device copy gate, sync FR-017,
holds hydration until the session is known).

## API contract

No endpoint of ours. One call to the library (ADR-0003, the web app calls
it directly), added to the search domain's existing client:

### `NasaImagesApi.lookup(id)` → `GET {NASA_API_BASE_URL}/search?nasa_id=<id>&media_type=image`

- Validated with `nasaSearchResponseSchema`, mapped with `toSearchResult`;
  the first item whose `nasa_id` equals `id` → `SearchResult`; no such
  item → `null` (`missing`).
- `CACHE_POLICY { group: 'nasa_id:<id>', ttlMs: cacheTtlMs }` and the
  search's `RETRY_POLICY` (typeahead FR-014, FR-017).
- Exported through `features/search/index.ts`.
- Errors: as every NASA call, `AppError` from `error.interceptor.ts`.

## Web

No route. The search page's row gains a slot (Q4 A):

```
search.page.html  row: [search box][clear-history slot][images-control slot]
                                                        └ NgComponentOutlet of SEARCH_ROW_EXTRA
app.routes.ts     providers: { provide: SEARCH_ROW_EXTRA, useValue: AnnotatedImagesControlComponent }
```

| Piece                             | Kind                                          | Does                                                                                                                                                                   | FR                             |
| --------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `AnnotatedImagesControlComponent` | container (like the viewer dialog)            | The always-shown icon button "Images with polygons" (`aria-expanded`, `aria-controls`); inert until the app is usable; `@defer`s the panel, prefetched on idle         | FR-001–FR-004, FR-024, FR-025  |
| `AnnotatedImagesPanelComponent`   | presentational, deferred chunk                | A `cdkConnectedOverlay` under the field's row, full row width; loading / empty / list; listbox semantics; Arrow / Home / End / Enter / Space / Escape; announces count | FR-005, FR-009, FR-020, FR-021 |
| `AnnotatedImageItemComponent`     | presentational                                | Thumbnail (`ngSrc`, reserved box, placeholder; "Needs a connection" placeholder offline), title (cut, full in the accessible name), "N polygons", the offline mark     | FR-007, FR-008, FR-019         |
| virtual list                      | `CdkVirtualScrollViewport`, fixed item height | Bounded rows; `scrolledIndexChange` → visible ids for lookups                                                                                                          | FR-010                         |

Actions (`annotationsActions`, events): `imagesPanelToggled { open }`,
`imagesVisible { ids }`, `imageLookedUp { imageId, result | null }`,
`imageLookupFailed { imageId, error }`, `annotatedImageChosen { imageId }`,
`savedOfflineKnown { ids }`.

Selectors: `selectAnnotatedImageItems` (grouping, FR-006 order: `changedAt`
desc, then display title `localeCompare(…, 'en')`), `selectImagesPanelView`
(the union), `selectAnnotatedImageCount` (announcements, FR-021).

Effects:

- `lookUpVisible` — `imagesVisible` → ids without a lookup or with a
  `failed` one → `mergeMap(…, LOOKUP_CONCURRENCY = 4)` over
  `NasaImagesApi.lookup`; offline: nothing (FR-019, PWA FR-012) (Q3 A).
- `keepFetchedTitle` — `imageLookedUp` for an image without a stored title
  → `frameMeasured`-style title write (`toImageTitle`), so persistence and
  sync carry it as today (Q2 B).
- `openChosenImage` — `annotatedImageChosen` → the same dialog config as
  `openViewer` with `data: { result }`, where `result` is the lookup's
  `SearchResult` when found, else a stand-in from the stored image (`image:
null`, title as FR-008); `restoreFocus` returns to the item (FR-015).
  Does **not** go through `searchActions.resultActivated`, so no phrase
  gains a use (FR-013, query-history FR-006).
- `resolveViewerImage` (changed) — for a viewer opened from the panel:
  online and no found lookup → run the lookup, then `network` with the
  looked-up `SearchImage` (`ViewerImageSource.network` gains an optional
  `image`; the dialog prefers it over `result.image`); `missing` / failed →
  the existing error with "Try again", which re-runs the lookup (FR-016);
  offline → the saved copy or `unavailable` as today (FR-019).
- `saveViewerImage` — unchanged, but `imageLoaded` carries the looked-up
  URL, so a larger image opened from the panel is saved too (PWA FR-011).
- `markSavedOffline` — panel opened while offline, or the connection lost
  with it open → `OfflineStore.savedImageIds()` (new: the ids of `image:`
  entries) → `savedOfflineKnown`; online again → cleared within 1 s via
  `NETWORK_ONLINE` (FR-019).

Focus rules in the panel (FR-011, FR-015, FR-020): the focused item is
tracked by id; when it leaves the list, focus goes to the next, the
previous, or the control. `focusout` closes the panel unless focus went to
a dialog opened from it (a flag set before `annotatedImageChosen`).
Activating the control moves focus off the field, which already closes
the suggestions (query-history FR-016), so FR-004 needs no call into the
search page.

UI states: loading (spinner, "Loading images…"), empty ("No images with
polygons yet" + "Polygons are drawn in an image opened from the
results."), data. Errors are per item (placeholder thumbnail, "Untitled
image"); the panel has no failed state of its own (FR-009).

## Hint sentence (typeahead FR-018, prerender FR-001, changed 2026-12-06)

- `search.page.ts` `hintMessage`: `''` in the idle state as in
  `too-short`; `AsyncStateComponent` already renders no message for `''`.
- Tests: `search.page.spec.ts` "FR-018: idle shows a hint and no list"
  asserts the title and the absence of the sentence;
  `e2e/prebuilt/first-page.prebuilt-spec.ts` asserts the sentence is
  absent; `scripts/prebuilt-pages.spec.mts` fixture without it;
  `checkSearchPage` refuses a page that still carries it;
  `e2e/prebuilt/takeover.prebuilt-spec.ts` re-run (the hint's box is
  shorter, still identical before and after takeover).
- `async-state.component.spec.ts` keeps its generic sample text.

## Prebuilt page (FR-024, FR-025; prerender FR-001 changed 2026-12-06)

- The control is the same static `<button>` on the server and the client
  (no count, no state), so hydration matches; it is inert (`disabled`
  attribute absent, a click ignored) until the store is hydrated — the
  panel's code is not loaded before.
- `scripts/prebuilt-pages.mts` `checkSearchPage`: requires a button with
  `aria-label="Images with polygons"`; the personal-wording list is
  unchanged (the label matches none of its patterns).
- `e2e/prebuilt/takeover.prebuilt-spec.ts`: the control's box is identical
  before and after takeover, on a device with annotated images and one
  without; `no-personal-data.prebuilt-spec.ts`: the signed-in device also
  holds a polygon on a titled image; the title and any polygon count are
  absent from the delivered pages.
- The perf build check (Material dialog code refused on the first page)
  also covers the overlay and virtual-scroll code of the deferred panel.

## File structure

```
packages/contracts/                                   # unchanged (Q1 A, Q2 B)
apps/api/                                             # unchanged
apps/web/src/app/
├── app.routes.ts                                     # provides SEARCH_ROW_EXTRA (Q4 A)
├── core/
│   ├── config/annotated-images-config.token.ts       # lookupConcurrency 4, itemHeightPx, overscan
│   ├── ui/search-row-extra.token.ts                  # InjectionToken<Type<unknown> | null> (Q4 A)
│   └── offline/offline-store.ts                      # + savedImageIds()
├── features/search/
│   ├── data/nasa-images.api.ts                       # + lookup(id)
│   ├── pages/search/search.page.{ts,html}            # slot; hint sentence removed
│   └── index.ts                                      # + lookup's types if needed
├── features/annotations/
│   ├── data/annotated-images.models.ts               # AnnotatedImageItem, ImagesPanelView, Lookup
│   ├── state/annotations.{actions,reducer,selectors,effects}.ts
│   ├── components/annotated-images-control/          # container
│   ├── components/annotated-images-panel/            # presentational, deferred
│   ├── components/annotated-image-item/              # presentational
│   ├── components/polygon-editor-dialog/             # prefers the looked-up image
│   └── index.ts                                      # + AnnotatedImagesControlComponent
apps/web/scripts/prebuilt-pages{,.spec}.mts           # control required; hint sentence refused
apps/web/e2e/
├── fixtures/nasa.ts                                  # answers `nasa_id` lookups
├── annotated-images.e2e-spec.ts                      # user stories 1–4
├── pwa/offline.pwa-spec.ts                           # user story 5
└── prebuilt/{first-page,takeover,no-personal-data}.prebuilt-spec.ts
```

## Configuration

No environment variable. `ANNOTATED_IMAGES_CONFIG` (core/config):
`lookupConcurrency: 4`, `itemHeightPx: 72`, `overscanItems: 5`. The
lookup reuses `SEARCH_CONFIG.cacheTtlMs` and `retryDelaysMs`.

## Edge cases & security

- **Many images** (FR-010, SC-003): virtual list; lookups only for visible
  ids, 4 at once, each id once per session unless it failed (Q3 A).
- **The library no longer has the image** → `missing`; placeholder, title
  as stored or "Untitled image"; the viewer's error; polygons kept
  (FR-016).
- **Lookup returns another id first** (the search is a text search over
  `nasa_id`) → only an exact `nasa_id` match counts.
- **Last polygon removed while the panel is open** → the selector drops
  the item; the focus rule moves focus (FR-011).
- **A remote change during a gesture** (sync FR-010) → the held records
  reach the panel when the gesture ends; the panel does not hold them.
- **Signed out / session expired** → the store is emptied by the existing
  sign-out and gate paths; lookups of the account's images are dropped
  from state with it (FR-017).
- **Offline** → no lookups; `needsConnection` from the saved ids; marks
  cleared within 1 s of `online` (FR-019).
- **Before takeover** → the button exists but does nothing (FR-025).
- **Security**: titles from the library are rendered as text (Angular
  interpolation), never as HTML; ids are used only as a query parameter
  (`HttpParams` encodes them); thumbnails only from the URLs the mapper
  accepts.

## Verification

- Unit (Vitest), test names cite the FR:
  - selectors: grouping, order and both tie rules, deletion not moving an
    image up, the union (FR-006, FR-009);
  - reducer: lookups, panel, saved ids (FR-007, FR-019);
  - effects: concurrency 4 and no lookups offline (FR-010, FR-019), title
    kept (Q2 B), `openChosenImage` never dispatches `resultActivated`
    (FR-013), viewer source from the lookup and "Try again" (FR-016);
  - `NasaImagesApi.lookup`: params, exact match, `null`, schema failure;
  - components: control name and `aria-expanded`, panel keyboard and focus
    rules, item text and offline mark (FR-001, FR-011, FR-020, FR-021);
  - search page: the slot keeps the row (FR-002, FR-022) and the hint has
    no sentence (typeahead FR-018).
- Build checks (node:test): `checkSearchPage` requires the control and
  refuses the hint sentence.
- e2e (Playwright, NASA mocked): user stories 1–4 at desktop and 360 px;
  PWA suite: user story 5; prebuilt suite: user story 6 and the hint.
- Performance: SC-003 with 500 seeded images (panel open → first item,
  frame times while scrolling) in a Playwright measurement spec on the
  built output, as the prerender measurements do.
- QA: `/qa docs/specs/annotations/annotated-images/spec.md`.

## FR coverage

| FR             | Section                                             |
| -------------- | --------------------------------------------------- |
| FR-001–FR-003  | Web (control), Prebuilt page                        |
| FR-004, FR-005 | Web (control, panel, overlay)                       |
| FR-006         | Data model (view model), Web (selectors)            |
| FR-007, FR-008 | API contract (lookup), Web (item, keepFetchedTitle) |
| FR-009         | Data model (panel union)                            |
| FR-010         | Web (virtual list, lookUpVisible), Configuration    |
| FR-011         | Web (focus rules), Edge cases                       |
| FR-012–FR-016  | Web (openChosenImage, resolveViewerImage)           |
| FR-017, FR-018 | Edge cases (sign-out, gate), API contract           |
| FR-019         | Web (markSavedOffline, resolveViewerImage)          |
| FR-020–FR-023  | Web (panel), Verification                           |
| FR-024, FR-025 | Prebuilt page                                       |

Every FR is covered.

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md),
  [ADR-0003](../../../adr/0003-nasa-images-over-other-public-apis.md),
  [ADR-0011](../../../adr/0011-saved-content-in-indexeddb-through-own-wrapper.md),
  [ADR-0013](../../../adr/0013-build-time-prerender-with-hydration.md);
  a new one for the search-row slot once Q4 is answered
- Plans touched: [`search/typeahead-results`](../../search/typeahead-results/plan.md)
  (hint, lookup), [`platform/prerender`](../../platform/prerender/plan.md)
  (build check), [`annotations/polygon-editor`](../polygon-editor/plan.md)
  (viewer source)
