---
spec: ./spec.md
tasks: ./tasks.md
status: Implemented
owner: '@reddnick'
created: 2026-12-06
updated: 2026-12-07
related-adrs: [ADR-0002, ADR-0003, ADR-0011, ADR-0013, ADR-0015]
---

# Plan: Annotated Images

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Decisions

The owner's answers of 2026-12-06 (`handoff/decisions.md`), each the
recommended option. The rest of this plan describes only the chosen
design.

- **D1 — An annotated image's pictures are found by a lookup by id in the
  library** (owner: "Look up by id in the library"). The library's search
  by `nasa_id` returns the item with its links, mapped by the existing
  `toSearchResult`; no contract, synced shape or migration changes, and
  old records and images from other devices work the same.
  - Not chosen: storing the asset addresses with the image (optional URL
    fields on `persistedImageSchema` and `imageRecordSchema`, a
    `sync_images` migration, and still a lookup and a synced back-fill for
    every older record); deriving them from the id by the library's file
    naming (a convention, not a contract — the mapper prefers the
    `preview` link for that reason — and the larger image's variant is not
    knowable).
- **D2 — A title fetched for an untitled image is kept and synced**
  (owner: "Keep and sync the fetched title"), through the existing title
  path (`frameMeasured`, sync FR-007), so other devices, offline use and
  the sync messages have it. The title is the library's, so the write
  cannot lose the user's work.
  - Not chosen: shown only ("Untitled image" again after a reload or
    offline); kept on this device only (device and account disagree).
- **D3 — Lookups for visible items only, up to 4 at once, remembered for
  the session** (owner: "Visible items only, up to 4 at once, for the
  session"), in state and the 5-minute HTTP cache; a failed lookup is
  tried again the next time the item is shown.
  - Not chosen: a device cache across reloads (one more store to clear on
    sign-out, `platform/pwa` FR-025); every image looked up when the panel
    opens (500 requests per opening at the account's quota).
- **D4 — A slot on the search page** (owner: "A slot on the search page";
  [ADR-0015](../../../adr/0015-search-row-slot-filled-by-the-route.md)).
  Annotations owns the control and the panel; a `core/` token names the
  component beside "Clear history"; `app.routes.ts` fills it; the search
  page renders it with a small `RowExtraDirective`
  (`ViewContainerRef.createComponent`). `search` still imports no
  other domain.
  - Not chosen: `search` importing `annotations/index.ts` (two domains
    depending on each other); moving the field's row out of the search
    page into a container the shell composes.

## Summary

The images control and panel are an annotations-domain container on the
search page's field row (FR-001–FR-005, FR-020–FR-023; D4). The list is
a memoised selector over the polygons already in the annotations store —
grouped by image, ordered by the latest `changedAt`, ties by title
(FR-006, FR-009, FR-011, FR-017). Thumbnails and titles come from a
library lookup by id for the items near the visible part, at most 4 at
once (FR-007, FR-008, FR-010; D1, D3), and a fetched title is written
back through the existing title path (D2). Choosing an item opens the
existing viewer at once with the stored frame and resolves its picture from
the lookup online or the saved copy offline (FR-012–FR-016, FR-019); the
panel stays open beneath it (FR-015). The control is plain markup, drawn
in the prebuilt page; the panel's code is deferred so it never reaches the
first page (FR-024, FR-025). No persisted shape, contract, API endpoint or
migration changes. The same branch removes
the hint sentence (typeahead FR-018, prerender FR-001), § Hint sentence.

## Data model

Nothing persisted changes (D1, D2). The stored Annotated Image stays
`{ id, frameWidth, frameHeight, title? }`; Polygon stays as is, its
`changedAt` gives the order.

New in the annotations state (memory only):

### `lookups` — one per looked-up image id

| Field     | Type                                                                                                                                                                      | FR                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `imageId` | NASA `nasa_id`                                                                                                                                                            | FR-007                 |
| `state`   | `{ status: 'loading' }` · `{ status: 'found'; result: SearchResult }` · `{ status: 'missing' }` (the library has no such image) · `{ status: 'failed'; error: AppError }` | FR-007, FR-008, FR-016 |

### `imagesPanel`

| Field                    | Type                         | FR                                                 |
| ------------------------ | ---------------------------- | -------------------------------------------------- |
| `isOpen`                 | `boolean`                    | FR-004                                             |
| `savedOfflineIds`        | `readonly string[] \| null`  | FR-019 (null: not known yet / online)              |
| `savedOfflineThumbnails` | `Record<imageId, objectUrl>` | FR-007, FR-019 (offline only; QA 2026-12-07 BUG 1) |

### `AnnotatedImageItem` (view model, derived — never stored)

| Field             | Source                                                                | FR             |
| ----------------- | --------------------------------------------------------------------- | -------------- |
| `id`              | the image id                                                          | FR-006         |
| `title`           | stored title, else the lookup's title, else `"Untitled image"`        | FR-008         |
| `polygonCount`    | polygons of the image                                                 | FR-007         |
| `changedAt`       | max `changedAt` of its current polygons                               | FR-006         |
| `thumbnailUrl`    | the lookup's `thumbnailUrl`, `null` until found / when none           | FR-007         |
| `savedThumbnail`  | offline, the thumbnail saved on the device (`savedOfflineThumbnails`) | FR-007, FR-019 |
| `needsConnection` | offline and `id` not in `savedOfflineIds`                             | FR-019         |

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
  item → `null` (`missing`); an item that says it is `id` but fails
  `nasaItemSchema` → a logged `response.invalid` failure, asked again the
  next time it is shown (review 2026-12-07).
- `CACHE_POLICY { group: 'nasa_id', ttlMs: cacheTtlMs, isValid }` — only
  an answer of the envelope's shape is cached, for the search too (review
  MEDIUM 3) — one group for
  every lookup, so a long panel never evicts the search's phrases (the
  cache keeps 50 groups) — and the search's `RETRY_POLICY` (typeahead
  FR-014, FR-017).
- Exported through `features/search/index.ts`.
- Errors: as every NASA call, `AppError` from `error.interceptor.ts`.

## Web

No route. The search page's row gains a slot (D4, ADR-0015):

```
search.page.html  row: [search box][clear-history slot][images-control slot]
                                                        └ RowExtraDirective renders SEARCH_ROW_EXTRA
app.routes.ts     providers: { provide: SEARCH_ROW_EXTRA, useValue: AnnotatedImagesControlComponent }
```

| Piece                             | Kind                                                                | Does                                                                                                                                                                         | FR                             |
| --------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `AnnotatedImagesControlComponent` | container (like the viewer dialog)                                  | The always-shown icon button "Images with polygons" (`aria-expanded`, `aria-controls`); no listener before takeover; `@defer`s the panel, prefetched when idle (`WHEN_IDLE`) | FR-001–FR-004, FR-024, FR-025  |
| `AnnotatedImagesPanelComponent`   | presentational, deferred chunk                                      | A `cdkConnectedOverlay` under the field's row, full row width; loading / empty / list; listbox semantics; Arrow / Home / End / Enter / Space / Escape; announces count       | FR-005, FR-009, FR-020, FR-021 |
| `AnnotatedImageItemComponent`     | presentational                                                      | Thumbnail (`ngSrc`, reserved box, placeholder; "Needs a connection" placeholder offline), title (cut, full in the accessible name), "N polygons", the offline mark           | FR-007, FR-008, FR-019         |
| virtual list                      | `CdkVirtualScrollViewport`, fixed item height, `overscroll-contain` | Bounded rows; `scrolledIndexChange` → visible ids for lookups                                                                                                                | FR-010                         |

Actions (`annotationsActions`, events): `imagesPanelToggled { open }`,
`imagesVisible { ids }`, `imageLookupStarted { imageId }` (the lookup's
`loading`, dispatched when its request starts), `imageLookedUp { imageId,
result | null }`, `imageLookupFailed { imageId, error }`,
`annotatedImageChosen { imageId }`, `savedOfflineKnown { ids | null }`
(`null`: online again). `viewerOpened` gains `isFromPanel?`, so the
viewer's picture is resolved from a lookup. `hydrated` keeps only the
lookups of the images it holds (FR-017). `frameMeasured` with a `title`
fills a known image's missing title and never replaces one (D2).

Selectors: `selectAnnotatedImageItems` (grouping, FR-006 order: `changedAt`
desc, then display title `localeCompare(…, 'en')`), `selectImagesPanelView`
(the union), `selectAnnotatedImageCount` (announcements, FR-021).

Effects:

- `lookUpVisible` — `imagesVisible`, once the list rests
  (`debounceTime(lookupPauseMs)`) → ids without a lookup or with a
  `failed` one, not already queued → `mergeMap(…, lookupConcurrency = 4)`
  over `NasaImagesApi.lookup`; an id scrolled away before its turn is
  dropped; offline: nothing (FR-019, PWA FR-012) (D3).
  `AnnotatedImageItemComponent` takes its item's fields as values (title,
  count, thumbnail, mark), so a list rebuilt after an answered lookup
  changes the inputs of that item only (SC-003); the selector stays pure
  (review HIGH 1, 2026-12-07).
- `keepFetchedTitle` — `imageLookedUp` for an image without a stored title
  → `frameMeasured`-style title write (`toImageTitle`), so persistence and
  sync carry it as today (D2).
- `openViewer` (changed) — `annotatedImageChosen` joins `resultActivated`
  in one stream with one `exhaustMap`, so one viewer is open at a time
  whichever asked (review MEDIUM 4); the same dialog config
  (`editorConfig`) with `data: { result, isFromPanel: true }`,
  where `result` is the lookup's
  `SearchResult` when found, else a stand-in from the stored image (`image:
null`, title as FR-008); `restoreFocus` returns to the item (FR-015).
  Does **not** go through `searchActions.resultActivated`, so no phrase
  gains a use (FR-013, query-history FR-006).
- `resolveViewerImage` (changed) — for a viewer opened from the panel:
  online and no found lookup → run the lookup, then `network` with the
  looked-up `SearchImage` (`ViewerImageSource.network` gains an optional
  `image`; the dialog prefers it over `result.image`); `missing` / failed →
  the existing error with "Try again", which re-runs the lookup (FR-016;
  the dialog offers it because of `isFromPanel`); offline → the saved copy
  or `unavailable` as today (FR-019). The dialog's title is the stored
  title, else the result's, else "Untitled image", so a title kept while it
  is open shows at once.
- `saveViewerImage` — unchanged, but `imageLoaded` carries the looked-up
  URL, so a larger image opened from the panel is saved too (PWA FR-011).
- `markSavedOffline` — panel opened while offline, or the connection lost
  with it open → `OfflineStore.savedImageIds()` (new: the ids of `image:`
  entries) and `OfflineStore.savedThumbnailUrls()` (new: saved thumbnails
  by the image id in their asset URL) → object URLs (`OfflineImages.source`)
  of the annotated images' saved thumbnails → `savedOfflineKnown { ids,
thumbnails }`; the item shows a saved thumbnail offline, the placeholder
  only without one (QA 2026-12-07 BUG 1); online again → cleared within
  1 s via `NETWORK_ONLINE` (FR-019).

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

- `search.page.ts` has no `hintMessage` any more: the hint binds only its
  title, and `AsyncStateComponent` renders no message for its default `''`
  (the idle and `too-short` states alike).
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
  (no count, `aria-expanded="false"`), so hydration matches. Before
  takeover it has no listener, and the press hydration's event replay
  hands in afterwards is ignored (its `timeStamp` is older than the
  control), so it opens nothing (FR-025); after takeover it opens the panel, which shows its
  loading state until the store is hydrated (FR-009 and its edge case
  "just after takeover") — the panel's code loads on that first use or
  when the browser is idle, never on the first page.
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
packages/contracts/                                   # unchanged (D1, D2)
apps/api/                                             # unchanged
apps/web/src/app/
├── app.routes.ts                                     # provides SEARCH_ROW_EXTRA (D4)
├── core/
│   ├── config/annotated-images-config.token.ts       # lookupConcurrency 4, itemHeightPx, overscan, lookupPauseMs
│   ├── ui/search-row-extra.token.ts                  # InjectionToken<Type<unknown> | null> (D4)
│   └── offline/offline-store.ts                      # + savedImageIds()
├── features/search/
│   ├── data/nasa-images.api.ts                       # + lookup(id)
│   ├── pages/search/search.page.{ts,html}            # slot; hint sentence removed
│   ├── pages/search/row-extra.directive.ts           # renders SEARCH_ROW_EXTRA (ADR-0015)
│   └── index.ts                                      # + lookup's types if needed
├── features/annotations/
│   ├── data/annotated-images.models.ts               # AnnotatedImageItem, ImagesPanelView, Lookup
│   ├── state/annotations.{actions,reducer,selectors,effects}.ts
│   ├── components/annotated-images-control/          # container
│   ├── components/annotated-images-panel/            # presentational, deferred (+ panel-height.directive.ts)
│   ├── components/annotated-image-item/              # presentational
│   ├── components/polygon-editor-dialog/             # prefers the looked-up image
│   └── index.ts                                      # + AnnotatedImagesControlComponent
apps/web/scripts/prebuilt-pages{,.spec}.mts           # control required; hint sentence refused
apps/web/e2e/
├── fixtures/nasa.ts                                  # answers `nasa_id` lookups
├── annotated-images.e2e-spec.ts                      # user stories 1–4
├── pwa/offline.pwa-spec.ts                           # user story 5
├── perf/annotated-images.perf-spec.ts                # SC-003 (pnpm perf:annotated-images, built output)
└── prebuilt/{first-page,takeover,no-personal-data}.prebuilt-spec.ts
```

## Configuration

No environment variable. `ANNOTATED_IMAGES_CONFIG` (core/config):
`lookupConcurrency: 4`, `itemHeightPx: 72`, `overscanItems: 5`,
`lookupPauseMs: 150` (the list rests this long before its visible items
are looked up — none mid-scroll, SC-003), `lookupTimeoutMs: 15000` (a
lookup unanswered by then, retries included, fails as
`network.unavailable` and is asked again the next time its item is
shown; review MEDIUM 5). The
lookup reuses `SEARCH_CONFIG.cacheTtlMs` and `retryDelaysMs`.

## Edge cases & security

- **Many images** (FR-010, SC-003): virtual list; lookups only for visible
  ids, 4 at once, each id once per session unless it failed (D3).
- **A saved title of `""` or spaces** (hand-edited storage; the API refuses
  it) → `AnnotationsStorage` removes it before the shared schema (1–500
  characters) reads the image, so the image and its polygons are kept and
  the title is looked up like any missing one (owner 2026-12-07).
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
    kept (D2), `openViewer` for a panel image never dispatches `resultActivated`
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
  built output, as the prerender measurements do:
  `e2e/perf/annotated-images.perf-spec.ts`, `pnpm --filter web
perf:annotated-images` after a build, desktop and CPU ×4.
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
| FR-012–FR-016  | Web (openViewer, resolveViewerImage)                |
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
  [ADR-0013](../../../adr/0013-build-time-prerender-with-hydration.md),
  [ADR-0015](../../../adr/0015-search-row-slot-filled-by-the-route.md)
- Plans touched: [`search/typeahead-results`](../../search/typeahead-results/plan.md)
  (hint, lookup), [`platform/prerender`](../../platform/prerender/plan.md)
  (build check), [`annotations/polygon-editor`](../polygon-editor/plan.md)
  (viewer source)
