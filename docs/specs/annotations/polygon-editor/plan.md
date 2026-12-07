---
spec: ./spec.md
tasks: ./tasks.md
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-07
related-adrs: [ADR-0001, ADR-0002, ADR-0003, ADR-0005]
---

# Plan: Polygon Editor

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Summary

The viewer is a Material dialog (`MatDialog`, ADR-0005) opened by an effect of a new NgRx feature
`annotations` (`features/annotations/`, ADR-0002) when the search feature
dispatches `resultActivated` (FR-001). The photo is an `<img>` sized by its
known proportions (FR-002); a transparent `<canvas>` covers it and draws
only the polygons — NASA assets have no CORS headers, so drawing the photo
itself would taint the canvas (ADR-0003). Polygons are an `@ngrx/entity`
collection keyed by a generated id and grouped by image id; their vertices
are stored in the **image's own pixels** together with the frame
(`frameWidth × frameHeight`) they refer to (FR-013–FR-015, FR-023). One
uniform scale — displayed width ÷ frame width — maps image pixels to the
screen, so resizing, rotation on non-square images and different devices
need no special code (FR-022, FR-024). Drawing, dragging and rotating are a
pure state machine (`interaction.ts`) driven by Pointer Events; only the
results of a gesture (`polygonAdded`, `polygonMoved`, `polygonRotated`)
reach the store (FR-013). Geometry (centroid, rotation, clamping) is a set
of pure functions with their own tests. Persistence reuses the
`BrowserStorage` wrapper of the history feature (FR-016, FR-017). All
tolerances and limits live in `ANNOTATIONS_CONFIG`.

Key decisions:

- **Image pixels + frame as the coordinate system.** Vertices never depend
  on the window; the `frame` lets the reducer rescale if the image is ever
  served at a different natural size (`frameMeasured`).
- **Rotation is stored as an angle around the area centroid**, vertices
  stay unrotated. Moving translates the vertices, so translation and
  rotation commute and the centroid is always `centroid(vertices)`.
- **Transient state in the component, facts in the store** (ADR-0002):
  the draft, the drag offset, the selection and the hover live in signals
  of the canvas component; the store sees one action per finished gesture.
- **The dialog component is lazy-loaded** by the effect
  (`import()` before `MatDialog.open`), so canvas code is not in the initial
  bundle of the search page. As built (perf item 4, 2026-12-05): the effect
  opens it through `LazyDialog.open` (`shared/ui/dialog/`), which loads
  Material's dialog code alongside the editor on the first open, so neither
  is on the first page.

## Data model

### `Polygon` (entity, `features/annotations/data/annotation.models.ts`)

| Field        | Type                | Constraints                                                    | FR                     |
| ------------ | ------------------- | -------------------------------------------------------------- | ---------------------- |
| `id`         | `string`            | `IdGenerator.next()` (`crypto.randomUUID`), entity key         | FR-013                 |
| `imageId`    | `string`            | NASA `nasa_id` of the image; index for selectors               | FR-014                 |
| `vertices`   | `Vertex[]`          | 3–50 points `{ x, y }` in image px, unrotated, insertion order | FR-007, FR-011, FR-023 |
| `rotation`   | `number`            | radians, normalised to `(-π, π]`, around `centroid(vertices)`  | FR-020, FR-022         |
| `colorIndex` | `number`            | `0 … palette.length − 1`, assigned `count % palette.length`    | FR-010                 |
| `order`      | `number`            | draw order within the image; `max + 1` on insert               | FR-015, FR-018         |
| `createdAt`  | `number` (epoch ms) | set on insert                                                  | —                      |

### `AnnotatedImage` (entity)

| Field         | Type     | Constraints                                   | FR             |
| ------------- | -------- | --------------------------------------------- | -------------- |
| `id`          | `string` | NASA `nasa_id`, entity key                    | FR-014         |
| `frameWidth`  | `number` | natural width of the viewer image in px (> 0) | FR-023, FR-024 |
| `frameHeight` | `number` | natural height in px (> 0)                    | FR-023, FR-024 |

Only the frame is persisted; the image URL and title come from the
`SearchResult` the viewer is opened with.

### `AnnotationsState` (NgRx feature `annotations`)

```ts
interface AnnotationsState {
  images: EntityState<AnnotatedImage>;
  polygons: EntityState<Polygon>;
  hydrated: boolean;
}
```

Adapters: `createEntityAdapter<AnnotatedImage>()` and
`createEntityAdapter<Polygon>({ sortComparer: false })`.

### Persisted shape (`annotations.schemas.ts`, key `nasa-search.annotations.v1`)

```json
{
  "version": 1,
  "images": [{ "id": "PIA12235", "frameWidth": 859, "frameHeight": 1280 }],
  "polygons": [
    {
      "id": "…",
      "imageId": "PIA12235",
      "vertices": [
        { "x": 120, "y": 80 },
        { "x": 300, "y": 90 },
        { "x": 210, "y": 260 }
      ],
      "rotation": 0.26,
      "colorIndex": 0,
      "order": 0,
      "createdAt": 1764766800000
    }
  ]
}
```

Zod with per-entry `.catch(null)` as in the history plan; a polygon whose
`imageId` has no image, or with < 3 / > 50 vertices, is dropped (FR-017).

### Transient (component signals, never stored)

```ts
type Interaction =
  | { kind: 'idle' }
  | { kind: 'drawing'; vertices: Vertex[]; pointer: Vertex | null; hinted?: true } // hinted: a refused close showed the hint
  | { kind: 'dragging'; id: string; grab: Vertex; delta: Vertex }
  | { kind: 'rotating'; id: string; startAngle: number; startRotation: number; rotation: number }
  | { kind: 'nudging'; id: string; vertices: Vertex[]; rotation: number }; // keyboard, flushed on keyup
```

Plus `selectedId: signal<string | null>`, `imageStatus: 'loading' |
'ready' | 'error'`, `displaySize`, `hint`.

`ANNOTATIONS_CONFIG` (`core/config/annotations-config.token.ts`):

| Key                               | Default                                                                                                                            | FR     |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------ |
| `palette`                         | 6 entries `{ fill: 'rgba(255,193,7,.35)', stroke: '#FFC107' }`… — amber, green, blue, pink, purple, teal (reference colours first) | FR-010 |
| `maxPolygonsPerImage`             | `20`                                                                                                                               | FR-011 |
| `maxVertices`                     | `50`                                                                                                                               | FR-011 |
| `closeTolerancePx`                | `8` (display px)                                                                                                                   | FR-007 |
| `minVertexDistancePx`             | `4` (display px)                                                                                                                   | FR-008 |
| `hitTolerancePx`                  | `8` (display px)                                                                                                                   | FR-025 |
| `handleOffsetPx`                  | `40` (display px above the centroid)                                                                                               | FR-020 |
| `rotationSnapDeg`                 | `15`                                                                                                                               | FR-021 |
| `nudgePx` / `nudgeFastPx`         | `1` / `10` (image px)                                                                                                              | FR-031 |
| `rotateStepDeg` / `rotateFastDeg` | `1` / `15`                                                                                                                         | FR-031 |
| `fallbackAspect`                  | `4 / 3`                                                                                                                            | FR-002 |
| `persistDebounceMs`               | `250`                                                                                                                              | FR-016 |
| `storageKey`                      | `'nasa-search.annotations.v1'`                                                                                                     | FR-016 |

Storage: `localStorage` through the shared `BrowserStorage` (see the
history plan for the reasoning and the degraded mode).

## API contract

None — no `apps/api` endpoint in tier 1. The image is fetched by the
browser from `images-assets.nasa.gov` (ADR-0003) as a plain `<img>`. The
storage key and shape above are the only contract; `sync/user-data`
(tier 2) will reuse `persistedAnnotationsSchema`.

## Web

No new route: the viewer is a `MatDialog` over `/search` (FR-001, FR-004).
Feature state and effects were planned at the root (`app.config.ts`); as
built they are registered on the `/search` route, with hydration deferred,
to keep the initial bundle small — see «As built».

### Actions (`annotations.actions.ts`, `createActionGroup({ source: 'Annotations' })`)

| Action                                              | Who                            | FR                             |
| --------------------------------------------------- | ------------------------------ | ------------------------------ |
| `hydrated({ images, polygons })`                    | hydrate effect                 | FR-016, FR-017                 |
| `viewerOpened({ image: AnnotatedImage \| { id } })` | openViewer effect              | FR-001, FR-014                 |
| `frameMeasured({ imageId, width, height })`         | dialog, on `<img>` `load`      | FR-002, FR-023, FR-024         |
| `polygonAdded({ polygon })`                         | dialog ← canvas `polygonDrawn` | FR-007, FR-010, FR-011, FR-013 |
| `polygonMoved({ id, vertices })`                    | dialog ← canvas                | FR-013, FR-018, FR-019         |
| `polygonRotated({ id, rotation })`                  | dialog ← canvas                | FR-013, FR-020                 |
| `polygonRemoved({ id })`                            | dialog                         | FR-027                         |
| `imageCleared({ imageId })`                         | dialog, after confirm          | FR-027                         |

### Effects (`annotations.effects.ts`, functional; root)

1. **openViewer** — `ofType(searchActions.resultActivated)` →
   `concatLatestFrom(({ id }) => store.select(selectResultById(id)))` →
   `exhaustMap` (one dialog at a time) → `from(import('…/polygon-editor-
dialog.component'))` → `dialog.open(PolygonEditorDialogComponent, { data: { result },
maxWidth: '96vw', width: 'min(96vw, 1200px)', panelClass:
'app-polygon-editor', restoreFocus: true, autoFocus: 'first-tabbable' })`
   (`MatDialog`, ADR-0005) → `map(() =>
viewerOpened({ image: fromResult(result) }))` where `fromResult` builds
   `{ id, frameWidth, frameHeight }` from `result.image` dims, or `{ id }`
   when unknown (FR-001, FR-002). The effect returns `viewerOpened`; the
   dialog's `afterClosed` is not needed by the store.
2. **hydrate** — `ofType(rootEffectsInit)` → `AnnotationsStorage.load()` →
   `hydrated`.
3. **persist** — `ofType(polygonAdded, polygonMoved, polygonRotated,
polygonRemoved, imageCleared, frameMeasured)` →
   `debounceTime(persistDebounceMs)` → `concatLatestFrom(selectPersistable)`
   → `AnnotationsStorage.save(...)`, `{ dispatch: false }` (FR-016).

### Reducer rules (`annotations.reducer.ts`, `createAnnotationsFeature(config)`)

- `hydrated` → `setAll` on both collections, `hydrated: true`.
- `viewerOpened` → `images.upsertOne` only if the image is unknown (an
  existing frame is never overwritten by search-result dims; `frameMeasured`
  is the authority).
- `frameMeasured` → if the image has no frame, set it. If it has one and
  `width/height` differ, **rescale** every polygon of the image by
  `sx = width / frameWidth`, `sy = height / frameHeight` (vertices only;
  rotation unchanged) and set the new frame (FR-023, FR-024 — keeps the
  polygons over the same points of the picture if a different variant is
  ever served).
- `polygonAdded` → ignored when the image already has
  `maxPolygonsPerImage` polygons or `vertices.length` is outside `3…50`
  (the component guards first; the reducer is the last line — FR-011);
  else `addOne` with `order = max(order of image) + 1`.
- `polygonMoved` → `updateOne({ vertices })`; `polygonRotated` →
  `updateOne({ rotation })` normalised to `(-π, π]`.
- `polygonRemoved` → `removeOne`; `imageCleared` → `removeMany(ids of
image)`; images without polygons are kept (frame is cheap and useful).

### Selectors (`annotations.selectors.ts`)

`selectAnnotationsHydrated`, `selectImage(imageId)` (factory),
`selectPolygonsForImage(imageId)` (factory; filtered and sorted by `order`),
`selectPolygonCount(imageId)`, `selectPersistable` (`{ images, polygons }`
arrays for storage).

### Geometry (`data/geometry.ts`, pure)

| Function                                          | Behaviour                                                                                    | FR             |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------- |
| `centroid(vertices)`                              | area centroid (shoelace); falls back to the vertex mean when the area is ~0                  | FR-020, FR-022 |
| `rotatePoint(p, c, θ)` / `worldVertices(polygon)` | vertices rotated by `rotation` around `centroid(vertices)`                                   | FR-022, FR-024 |
| `bbox(points)`                                    | min/max                                                                                      | FR-019         |
| `translate(vertices, d)`                          | new array                                                                                    | FR-018         |
| `clampDelta(worldBbox, d, frame)`                 | shrinks `d` so the bbox stays inside `[0, w] × [0, h]`                                       | FR-019         |
| `angleAt(c, p)`                                   | `atan2`                                                                                      | FR-020         |
| `snap(θ, stepRad)`                                | nearest multiple                                                                             | FR-021         |
| `distance(a, b)`                                  |                                                                                              | FR-007, FR-008 |
| `pointInPolygon(p, points)`                       | ray casting — tests and the keyboard path; the canvas uses `Path2D.isPointInPath` at runtime | FR-018, FR-026 |
| `toImage(pt, view)` / `toDisplay(pt, view)`       | `view = { scale, offsetX, offsetY }`, `scale = displayWidth / frameWidth`                    | FR-023, FR-025 |

### Interaction state machine (`components/polygon-canvas/interaction.ts`, pure)

`step(state, event, ctx): { state; emit: Emit[] }` where `event` is one of
`pointerDown { pt, hit }`, `pointerMove { pt, shift }`, `pointerUp`,
`doubleClick`, `key { key, shift }`, `cancel`; `hit` is `{ kind: 'handle' }
| { kind: 'polygon'; id } | { kind: 'empty' }` computed by the component
(top-most polygon first — FR-018); `ctx` carries config, the view, the
polygons and the frame. `Emit` is `drawn { vertices }`, `moved { id,
vertices }`, `rotated { id, rotation }`, `select { id | null }`, `remove
{ id }`, `hint { text }`, `limit`. Rules (FR-006–FR-009, FR-012, FR-018–
FR-021, FR-026, FR-031):

- `idle` + down on empty → `drawing` with one vertex (FR-006, FR-026
  deselects); down on polygon → `select` + `dragging` (FR-018, FR-026);
  down on handle → `rotating`.
- `drawing` + down anywhere → add vertex unless within
  `minVertexDistancePx / scale` of the last (FR-008) or, with ≥ 3
  vertices, within `closeTolerancePx / scale` of the first → `drawn`
  (FR-007); with exactly two vertices a press near the first is a refused
  close — no vertex, `hint` and `hinted: true` (FR-007, changed
  2026-12-04); with one it is an ordinary vertex (FR-007, changed
  2026-12-03); `doubleClick` / Enter → `drawn` if
  ≥ 3 else `hint` and `hinted: true`; the next added vertex emits `hint
{ text: null }`, which clears the hint line (FR-007, changed 2026-12-03);
  Escape → `idle` (FR-009); vertex count at `maxVertices` → `limit`
  (FR-011); presses on existing polygons add vertices (FR-012).
- `dragging` + move → `delta = clampDelta(...)` (FR-019); up → `moved`
  with translated vertices (FR-013); Escape → `idle` without emit.
- `rotating` + move → `rotation = startRotation + (angleAt(c, pt) −
startAngle)`, snapped when `shift` (FR-021); up → `rotated` (FR-013).
- `idle` with a selection + arrows / `[` `]` → `nudging` accumulating in
  local state; `keyup` → `moved` / `rotated` (FR-031); Delete / Backspace
  → `remove` (FR-027).

### Rendering (`components/polygon-canvas/canvas-renderer.ts`, pure over a `CanvasRenderingContext2D`-like interface)

`render(ctx, scene)` with `scene = { polygons, paths, draft, interaction,
selectedId, view, dpr, palette, config }`: fills (`fill` colour, α .35),
2 px strokes, 5 px vertex dots, selected polygon with a 3 px stroke, a
handle line from the centroid up `handleOffsetPx` and a 7 px handle circle,
the draft as an open polyline with a dashed segment to the pointer and a
translucent preview fill once it has ≥ 2 vertices (FR-006, FR-010, FR-026).
`Path2D` per polygon is cached in a `WeakMap<Polygon, { scale; path }>` —
store updates are immutable, so a new polygon object means a new path
(FR-028).

### Components

| Component                         | Kind             | Inputs / outputs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | FR                                                           |
| --------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `PolygonEditorDialogComponent`    | container (lazy) | `MAT_DIALOG_DATA { result }` and `MatDialogRef`; reads `selectImage`, `selectPolygonsForImage`, `selectPolygonCount`; `imageStatus`, `attempt`, `selectedId`, `angle`, `hint` signals; `<img ngSrc fill priority (load)="onLoad" (error)="onError">` in a `figure` with `aspect-ratio` from the frame or `fallbackAspect` and `max-height: 80vh`; `<app-polygon-canvas>` over it; overlays for loading / error + "Try again" (`attempt++` → `?r=n` on the URL); toolbar: hint, angle readout (`aria-live="polite"`), count (`aria-live`), "Delete selected", "Remove all" (→ `ConfirmDialogComponent` via `MatDialog` → `imageCleared`); close button last in DOM, top-right by CSS; `LiveAnnouncer` on count change | FR-001–FR-005, FR-011, FR-027, FR-029, FR-032                |
| `PolygonCanvasComponent`          | presentational   | `polygons`, `frame`, `selectedId` (model), `palette`, `config` inputs; `polygonDrawn`, `polygonMoved`, `polygonRotated`, `hint`, `limitHit`, `draftSize` (vertices of the open draft, `null` without one — FR-029, changed 2026-12-07) outputs; host `<canvas tabindex="0" role="application" aria-label>` with `touch-action: none`; `ResizeObserver` → `displaySize`; `devicePixelRatio` scaling; Pointer Events with `setPointerCapture`; keydown/keyup; rAF scheduler (`dirty` flag, one frame per change)                                                                                                                                                                                                       | FR-006–FR-009, FR-012, FR-018–FR-026, FR-028, FR-030, FR-031 |
| `EditorToolbarComponent`          | presentational   | `count`, `angle`, `hint`, `hasSelection` inputs; `deleteSelected`, `removeAll` outputs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | FR-027, FR-029                                               |
| `ConfirmDialogComponent` (shared) | presentational   | from the history plan                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | FR-027                                                       |

UI states of the dialog: image loading (reserved area + spinner) · image
error (retry; polygons still drawn over the reserved area) · ready. Tail
feedback: hint line, angle readout while rotating, limit notice (FR-011).

The hint line (FR-029, changed 2026-12-07) is, first to last: the editor's
message (a refused close, the vertex limit), the polygon limit, the draft's
line from `draftSize` (`DRAFT_HINT_FEW` under three vertices,
`DRAFT_HINT_CLOSABLE` from three), and the toolbar's `DEFAULT_HINT`.

Keyboard and focus (FR-004, FR-031, FR-032): `MatDialog` traps focus,
closes on Escape and on the backdrop, and restores focus to the row
(`restoreFocus: true`). The dialog has no header close icon of its own, so
the close button can be last in the Tab order: canvas → delete → remove all
→ close. Escape on the canvas while drawing discards the draft and does
**not** close the dialog (`stopPropagation` only in that case — FR-005,
FR-009); with no draft, Escape bubbles and closes.

Touch (FR-030): Pointer Events cover mouse, pen and touch; `touch-action:
none` on the canvas stops scrolling; the rotation handle is 14 px wide for
fingers; no pinch gestures.

Styling: the dialog uses the Material surface tokens through the
` inline` utilities (`bg-surface`, `text-on-surface`); the canvas
colours are the palette (programmatic, not CSS); when
`prefers-reduced-motion` matches, the effect passes
`enterAnimationDuration: 0` and `exitAnimationDuration: 0` in the dialog
config so it opens and closes without animation.

## File structure

Files that appear or change — the PR breakdown unit:

```
apps/web/src/app/
├── app.config.ts                                        # + provideState(annotationsFeature), provideEffects(annotationsEffects), ANNOTATIONS_CONFIG
├── core/
│   ├── config/annotations-config.token.ts               # ANNOTATIONS_CONFIG + DEFAULT_ANNOTATIONS_CONFIG
│   ├── id/id-generator.ts (+ .spec.ts)                  # IdGenerator.next() → crypto.randomUUID()
│   └── storage/browser-storage.ts                       # shared (history plan) — whichever feature lands first creates it
└── features/annotations/
    ├── index.ts                                         # annotationsFeature, annotationsEffects (for app.config) — nothing else is public
    ├── data/
    │   ├── annotation.models.ts                         # Vertex, Polygon, AnnotatedImage, Frame
    │   ├── annotations.schemas.ts                       # persistedAnnotationsSchema (Zod)
    │   ├── annotations-storage.ts (+ .spec.ts)
    │   └── geometry.ts (+ .spec.ts)
    ├── state/
    │   ├── annotations.actions.ts
    │   ├── annotations.reducer.ts (+ .spec.ts)          # createAnnotationsFeature(config), two adapters
    │   ├── annotations.selectors.ts (+ .spec.ts)
    │   └── annotations.effects.ts (+ .spec.ts)          # openViewer (lazy import), hydrate, persist
    └── components/
        ├── polygon-editor-dialog/polygon-editor-dialog.component.{ts,html,scss} (+ .spec.ts)
        ├── polygon-canvas/
        │   ├── polygon-canvas.component.{ts,scss} (+ .spec.ts)
        │   ├── interaction.ts (+ .spec.ts)              # pure state machine
        │   ├── interaction.models.ts                    # its states, events and emitted facts
        │   ├── hit-test.ts (+ .spec.ts)                 # what a press lands on
        │   ├── handle.ts (+ .spec.ts)                   # where the rotation handle sits (FR-020)
        │   └── canvas-renderer.ts (+ .spec.ts)          # pure drawing over a ctx interface
        └── editor-toolbar/editor-toolbar.component.{ts,html} (+ .spec.ts)
apps/web/src/styles.scss                                 # + .app-polygon-editor dialog class
apps/web/e2e/annotations.e2e-spec.ts
```

Depends on `search/typeahead-results`: `searchActions.resultActivated`,
`selectResultById`, `SearchResult.image { url, width, height }` and
`thumbnailUrl` (fallback when `image` is `null`). Cross-domain imports go
through `features/search/index.ts` only.

## Configuration

| Variable                        | App | Description                   | Required | Default                      |
| ------------------------------- | --- | ----------------------------- | -------- | ---------------------------- |
| `ANNOTATIONS_CONFIG.storageKey` | web | `localStorage` key, versioned | yes      | `nasa-search.annotations.v1` |

No environment variables, no secrets.

## Edge cases & security

- **Unknown frame** (no dims on the chosen link): the figure takes
  `result.image.aspect` — the proportions of any sized link of the item,
  usually the preview (FR-002, changed 2026-12-03) — and `fallbackAspect`
  only when no link is sized; drawing is disabled until `load` fires and
  `frameMeasured` sets the frame, with the hint "Loading image…" (FR-002).
  Polygons already stored for the image are drawn only once the frame is
  known.
- **Different natural size than the stored frame** (variant changed, or
  the API resized an asset): `frameMeasured` rescales (see reducer); the
  polygons keep covering the same part of the picture.
- **No larger image**: `result.image` is `null` → the viewer uses
  `thumbnailUrl` and its dims if known (spec Edge Cases).
- **Image failure**: `imageStatus = 'error'`, retry re-requests with a new
  `?r=n` query; polygons are untouched (FR-003).
- **Huge originals** (> 8 000 px): the browser decodes once; the canvas
  only ever works at display size × DPR, so memory is bounded by the
  viewport (FR-028).
- **Clicks closer than 4 display px** are ignored; a click within 8 px of
  the first vertex closes a draft of three or more vertices (with two it is
  refused with the three-points hint — FR-007, changed 2026-12-04; with one
  it is an ordinary vertex — FR-007, changed 2026-12-03); both tolerances are divided by `scale` so they
  stay constant on screen (FR-007, FR-008, FR-025).
- **Self-intersecting / collinear polygons** are accepted; `centroid`
  falls back to the vertex mean when the shoelace sum is at most `1e-9` of
  the sum of its terms' sizes, so rotation still has a centre (FR-020,
  changed 2026-12-04). The test is relative: an outline drawn there and
  back on a 4000-pixel image leaves a rounding residue above a fixed
  `1e-9`, which put the centre off the image (QA re-test 3).
- **Selection on top**: `render` fills every polygon in stacking order,
  outlines the others, then draws the selection's outline, dots and handle
  last, so a later polygon cannot cover the handle (FR-026, changed
  2026-12-04); hit-testing is unchanged.
- **Limits**: the canvas refuses the 21st polygon / 51st vertex; the
  reducer ignores an over-limit `polygonAdded` anyway (FR-011). The hint
  follows the state, not the last refusal (QA re-test 4, 2026-12-04): the
  dialog derives the polygon-limit text from the image's count, so it shows
  at 20 and leaves below 20; the vertex-limit text shows on the vertex that
  reaches 50 and leaves with the draft (closed or discarded).
- **Drag to the edge**: `clampDelta` on the rotated bbox keeps every vertex
  inside the frame (FR-019); rotation is not clamped (centre stays inside).
  Per axis the allowed delta is `[min(0, −minX), max(0, width − maxX)]`, so a
  bbox that rotation left outside never goes further out and moves back in
  only as far as asked (FR-019, changed 2026-12-04, QA re-test 5).
- **Resize during a gesture**: `displaySize` changes `view.scale`; the
  interaction state is in image px, so the gesture continues correctly
  (spec User Story 5, scenario 4).
- **Escape precedence**: draft → discard; selection → deselect; otherwise
  the dialog closes (FR-004, FR-005, FR-009).
- **Two tabs**: last writer wins; no merge.
- **Storage unavailable / corrupted**: in-memory only; invalid entries
  dropped; polygons referencing an unknown image dropped (FR-017).
- **Pointer capture lost** (`pointercancel`, e.g. a system gesture):
  treated as `cancel` → `idle`, nothing emitted.
- **Security**: nothing executable is stored or rendered; image URLs come
  from the mapper's allow-list; `aria-label`s and titles are interpolated;
  the canvas never reads pixels from the photo (it cannot — no CORS).
- **Logging**: storage failures through the global `ErrorHandler` in
  development only.

## Verification

- **Unit (Vitest):**
  - `geometry.spec.ts` — FR-019–FR-024: centroid of a triangle and of a
    concave polygon; rotation keeps the centroid within 1e-9; a square
    stays a square at 37° on a 2:1 frame; `clampDelta` at each edge;
    `snap(θ, 15°)`; `toImage`/`toDisplay` round-trip at scales 0.25–3.
  - `interaction.spec.ts` — FR-006–FR-009, FR-012, FR-018–FR-021, FR-026,
    FR-031: every transition above with scripted event sequences, including
    close tolerance, min distance, 3-vertex rule, Escape precedence,
    top-most hit, shift snapping, nudging flushed on keyup, limits.
  - `canvas-renderer.spec.ts` — FR-010, FR-026, FR-028: draw calls recorded
    on a fake context (fill/stroke colours from the palette, dot count,
    handle drawn only for the selection, Path2D reused across frames).
  - `annotations.reducer.spec.ts` — FR-011, FR-013–FR-015, FR-017, FR-027:
    add / move / rotate / remove / clear / hydrate; `frameMeasured`
    rescale; over-limit ignored; order assignment; `viewerOpened` does not
    overwrite a frame.
  - `annotations.selectors.spec.ts` — FR-014, FR-015: per-image filtering
    and order.
  - `annotations.effects.spec.ts` (marbles) — FR-001, FR-016: dialog
    opened with the right data on `resultActivated`, one at a time; persist
    debounced; hydrate on init.
  - `annotations-storage.spec.ts` — FR-016, FR-017: round-trip, invalid
    entries dropped, orphan polygons dropped.
  - `polygon-canvas.component.spec.ts` — FR-006, FR-018, FR-020, FR-025,
    FR-030, FR-031: Pointer Event sequences → outputs, with a stubbed 2D
    context, `Path2D` stub backed by `pointInPolygon`, and a `ResizeObserver`
    stub; keyboard nudging; `touch-action`.
  - `polygon-editor-dialog.component.spec.ts` — FR-001–FR-005, FR-027,
    FR-029, FR-032: loading / error / ready states, retry, aspect ratio
    from the frame and the 4:3 fallback, delete and remove-all flows with
    `provideMockStore`, live announcements, Tab order.
  - `editor-toolbar.component.spec.ts`, `id-generator.spec.ts`.
- **e2e (Playwright, `apps/web/e2e/annotations.e2e-spec.ts`, NASA mocked,
  a 400×300 test image served from the mock):** SC-001 (draw the three
  reference shapes with `page.mouse`), SC-002 (close, reopen → vertices in
  `localStorage` unchanged and the canvas pixel at each vertex has the
  polygon colour), SC-003 (resize viewport 1280 → 600, probe the pixel at
  each transformed vertex), SC-005 (rotate by a quarter turn via the
  handle → centroid unchanged within 1 px, read from storage), SC-006
  (reload keeps polygons), SC-007 (touch via `hasTouch` context; keyboard
  select / nudge / rotate / delete; axe scan on the open dialog), SC-008
  (no layout shift: figure box size before and after `load` equal).
- **Performance (SC-004):** a Playwright trace while dragging a polygon
  with 20 polygons × 50 vertices; 95 % of frames < 16 ms, recorded in the
  README's performance section.
- **Manual / QA:** `/qa docs/specs/annotations/polygon-editor/spec.md`

## As built (2026-12-03)

Differences from the plan above, recorded as the code landed (docs/CLAUDE.md rule 10):

- Registration: state and effects are provided on the `/search` route through `app.routes.ts` (both domains load together, lazily), not in `app.config.ts`; `hydrate` is a deferred one-shot because `rootEffectsInit` never reaches route-level effects — see HANDOFF → Deviations.
- `annotations.reducer.ts`: `createAnnotationsReducer(config)` + `createFeatureSelector`, as in the search feature; colours follow `order % palette.length`, so a removal never gives the next polygon its neighbour's colour; `geometry.ts` gained `normaliseAngle`.
- Effects beyond the plan, from the query history's lessons: `persist` flushes on `PAGE_LEAVE`, `AnnotationsStorage.save()` never throws and returns whether the profile got the data, and a `sync` effect re-hydrates from another tab's change.
- `openViewer` takes `findResult` (production: `selectResultById` through the store — it is a factory, so a test cannot override it) and anchors the dialog to the top (`position: { top: '24px' }`), so a change of the toolbar's height never moves the picture; "Remove all" dispatches `clearRequested` and a `confirmClear` effect asks, as in the history.
- `PolygonCanvasComponent` is `app-polygon-canvas` with an inner `<canvas>` (an attribute selector on `canvas` gets a `div` host under `TestBed`); `touch-action: none` lives in its SCSS (template style bindings are lint-forbidden); hit-testing is a pure `hit-test.ts`; the canvas focuses with `preventScroll`.
- Keyboard selection (SC-007 needs "a polygon selected … with the keyboard alone", which no key did): Enter or Space in idle picks the next polygon from the top of the stack, Shift goes back.
- `EditorToolbarComponent`: the count is plain text (the dialog announces it once); the angle slot is always rendered; the hint takes its own line below `sm`.
- QA (2026-12-03, `.qa/reports/2026-12-03-2310-annotations-polygon-editor.md`): the figure's width is `min(100%, (100dvh − chrome) × aspect)` with a measured chrome (192 px from `sm`, 248 px below — 268 px since 2026-12-07, when the hint gained a line there, FR-029) instead of an 80vh cap, and the dialog is `96vw` wide; below 360 px the pane is full-screen (global rule in `styles.scss`); the dialog returns focus to the canvas (`PolygonCanvasComponent.focus()`) after Delete selected, a confirmed Remove all and Try again; a clicked result row becomes the listbox's active row (search feature), so focus returns to it.
- QA re-test (2026-12-03, `.qa/reports/2026-12-03-2332-annotations-polygon-editor-retest.md`): Escape stays in the editor only while a gesture is under way (a draft above all); with only a selection it reaches the dialog and closes it — the plan's "draft → selection → close" precedence contradicted FR-004, whose only exception is FR-009. The default hint names deleting too (FR-029).
- Owner decision 2026-12-03 (QA SPEC-GAP 1, FR-002 changed): `SearchImage` gained `aspect: number | null` — width ÷ height of the chosen link when it is sized, else of the largest sized link of the item (often only the preview), else `null`. `width` / `height` stay the chosen link's own, so the store's frame (`viewerOpened`) is never a guess and drawing still waits for the picture when they are missing; the dialog's `aspect` is frame → `result.image.aspect` → `fallbackAspect`. Scaling another link's dimensions into `width` / `height` was rejected: they would claim pixel sizes nobody measured, and `frameMeasured` would rescale on every such load. e2e: `PhraseFixture.sizedOnlyOnPreview` leaves the `~medium` link unsized and sizes the preview at half the picture.
- Owner decision 2026-12-03 (QA SPEC-GAP 2; FR-004, FR-007, FR-009 changed): Escape keeps its order (the first discards a draft, the second closes) and the spec now says so. `interaction.ts`: the close-on-first-vertex test needs ≥ 3 vertices, so a second point 4–8 px from the only one is a vertex, not a refused close; a refused close sets `hinted` on the draft and the next added vertex emits `hint { text: null }` — `Emit.hint.text` and the canvas `hint` output are `string | null`, the dialog already sets its `hint` signal from it, and the toolbar falls back to the default hint.
- Owner decision 2026-12-04 (follow-up to SPEC-GAP 2, two vertices; FR-007 changed): `addVertex` sends a press within the close tolerance of the first vertex to `closeDraft` from two vertices (`MIN_POLYGON_VERTICES - 1`), not three, so with two it adds nothing, sets `hinted` and emits the three-points hint — the same refusal as Enter or a double-click, and the next added vertex still clears it; with one vertex the press stays an ordinary vertex. The FR-008 check runs first, so a press that is also within 4 px of the last vertex is simply ignored.
- `annotations/annotated-images` (2026-12-07): the viewer also opens from the images panel. `openViewer` takes `annotatedImageChosen` too, in one stream with one `exhaustMap` (one viewer at a time from either source), with one dialog config (`editorConfig`) and one opening (`openEditor`); the panel's viewer gets `data: { result, isFromPanel: true }`, where `result` is the library lookup's or a stand-in (`image: null`, the stored title or `''`). `viewerOpened` carries `isFromPanel`; `ViewerImageSource.network` gains an optional `image` (the looked-up picture), which the dialog prefers over `result.image` for the `<img>` and for `imageLoaded`; `resolveViewerImage` asks the library for a panel viewer without a found lookup, and its "Try again" asks again. The dialog's title is the stored title, else the result's, else "Untitled image"; `frameMeasured` with a `title` fills a known image's missing title (never replaces one).
- e2e: the NASA fixture serves the `~medium` picture as a generated 400×300 PNG; positions are taken after the dialog's opening animation; SC-008 counts layout shifts after opening (opening itself blocks page scroll).

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0001](../../../adr/0001-file-names-keep-type-suffixes.md),
  [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md),
  [ADR-0003](../../../adr/0003-nasa-images-over-other-public-apis.md),
  [ADR-0005](../../../adr/0005-angular-material-over-primeng-after-licence-change.md)
- Upstream plans: [`search/typeahead-results`](../../search/typeahead-results/plan.md),
  [`search/query-history`](../../search/query-history/plan.md) (shared
  `BrowserStorage`, the confirm dialog)
- Downstream: `sync/user-data` (tier 2) reuses `persistedAnnotationsSchema`;
  "export annotated PNG" (tier 3) needs an image proxy with CORS
