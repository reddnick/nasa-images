---
spec: ./spec.md
plan: ./plan.md
status: Done
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-07
branch: feat/annotations-polygon-editor
---

# Tasks: Polygon Editor

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T211 geometry.ts + tests — FR-020 · apps/web/src/app/features/annotations/data/geometry.ts — <hash> (web 18/18)`

From the spec's FRs: a row opens its image in a dialog; polygons are drawn
on a canvas, kept in the store, moved by drag and drop, rotated around their
centre, and keep their proportions when the image is resized. For the user: a row opens the image in a dialog; polygons are drawn by
clicking points, moved by dragging, rotated by a handle, kept per image and
across reloads, and stay over the same pixels whatever the window size.
Third feature of tier 1; depends on `search/typeahead-results`
(`resultActivated`, `selectResultById`, `SearchResult.image`) and on
`search/query-history` for `BrowserStorage` and `ConfirmDialogComponent`.
Branch: `feat/annotations-polygon-editor`.

Order: Core → Data → State → Canvas → Dialog → e2e. Every code task
carries its `.spec.ts`; the test is written first and names the FR.

## Core

- [x] T200 `ANNOTATIONS_CONFIG` + defaults (palette of 6 `{ fill, stroke }`, `maxPolygonsPerImage` 20, `maxVertices` 50, `closeTolerancePx` 8, `minVertexDistancePx` 4, `hitTolerancePx` 8, `handleOffsetPx` 40, `rotationSnapDeg` 15, nudge 1/10 px, rotate 1/15°, `fallbackAspect` 4/3, `persistDebounceMs` 250, `storageKey`) — FR-002, FR-007, FR-008, FR-010, FR-011, FR-021, FR-025, FR-031 · plan «Data model» · `apps/web/src/app/core/config/annotations-config.token.ts`, `.spec.ts` — bbf936a (web 7/7)
- [x] T201 `IdGenerator` (`crypto.randomUUID` behind a service) + tests — FR-013 · `apps/web/src/app/core/id/id-generator.ts`, `.spec.ts` — 2e44e70 (web 5/5)

## Data

- [x] T210 `annotation.models.ts` (`Vertex`, `Polygon`, `AnnotatedImage`, `Frame`), `annotations.schemas.ts` (`persistedAnnotationsSchema`, `zod/mini`, per-entry `catch(null)`, polygons with < 3 / > 50 vertices or an unknown image dropped), `AnnotationsStorage.load()` / `save()` + tests — FR-014, FR-016, FR-017 · plan «Data model» (Persisted shape) · `apps/web/src/app/features/annotations/data/annotation.models.ts`, `annotations.schemas.ts`, `annotations-storage.ts`, `.spec.ts` — c21ceb2 (web 13/13)
- [x] T211 `geometry.ts` + tests: `centroid` (area centroid, mean fallback for ~0 area), `rotatePoint` / `worldVertices`, `bbox`, `translate`, `clampDelta`, `angleAt`, `snap`, `distance`, `pointInPolygon`, `toImage` / `toDisplay` — rotation keeps the centroid within 1e-9, a square stays a square at 37° on a 2:1 frame, clamp at each edge, round-trip at scales 0.25–3 — FR-018, FR-019, FR-020, FR-021, FR-022, FR-023, FR-024, FR-025, FR-026 · plan «Geometry» · `apps/web/src/app/features/annotations/data/geometry.ts`, `.spec.ts` — 9b4f20b (web 29/29)

## State

- [x] T220 — ad1c3aa (web reducer 13/13 + normaliseAngle; `createAnnotationsReducer(config)` as in the history, colour follows `order` so a removal never repeats a neighbour) · `annotations.actions.ts` (`hydrated`, `viewerOpened`, `frameMeasured`, `polygonAdded`, `polygonMoved`, `polygonRotated`, `polygonRemoved`, `imageCleared`) + `annotations.reducer.ts` (`createAnnotationsFeature(config)`, two adapters) + tests: add / move / rotate / remove / clear / hydrate, `frameMeasured` rescales existing polygons, `viewerOpened` never overwrites a frame, over-limit `polygonAdded` ignored, `order` assignment, rotation normalised to `(-π, π]` — FR-011, FR-013, FR-014, FR-015, FR-017, FR-023, FR-024, FR-027 · plan «Reducer rules» · `apps/web/src/app/features/annotations/state/annotations.actions.ts`, `annotations.reducer.ts`, `.spec.ts`
- [x] T221 — 04b0136 (web 5/5) · `annotations.selectors.ts` + tests: `selectImage(id)`, `selectPolygonsForImage(id)` (filtered, by `order`), `selectPolygonCount(id)`, `selectPersistable`, `selectAnnotationsHydrated` — FR-014, FR-015 · `apps/web/src/app/features/annotations/state/annotations.selectors.ts`, `.spec.ts`
- [x] T222 — a43e45f, 8fa90e5 (web effects 10/10): `hydrate` (deferred one-shot, not `rootEffectsInit`), `persist` (flushes on `PAGE_LEAVE`), `sync` across tabs (beyond the plan), `save()` never throws (web 20/20 with storage); `openViewer` (with a `findResult` parameter — `selectResultById` is a factory) and `confirmClear` (removing all asks through an action, as in the history) landed with T241 · `annotations.effects.ts` + marble tests: `openViewer` on `searchActions.resultActivated` (lazy `import()` of the dialog, `MatDialog.open` with the plan's config, `exhaustMap` so one dialog at a time, emits `viewerOpened`), `hydrate` on `rootEffectsInit`, `persist` debounced; `enterAnimationDuration: 0` when `prefers-reduced-motion` matches — FR-001, FR-002, FR-016 · plan «Effects» · `apps/web/src/app/features/annotations/state/annotations.effects.ts`, `.spec.ts`
- [x] T223 — 87d2392 (lint, typecheck, build: initial 379 kB, annotations a 5 kB lazy chunk; e2e history + shell 21/21) — on the search route via `app.routes.ts`, not in `app.config.ts` · Root registration in `app.config.ts`; `features/annotations/index.ts` exports only what `app.config` needs; the search domain's `index.ts` already exposes `resultActivated` and `selectResultById` — plan «Web», root CLAUDE.md rule 2 · `apps/web/src/app/app.config.ts`, `apps/web/src/app/features/annotations/index.ts`

## Canvas

- [x] T230 `interaction.ts` (pure state machine: `idle` / `drawing` / `dragging` / `rotating` / `nudging`; `step(state, event, ctx)` → `{ state, emit }`) + tests: add vertex, ignore within 4 px, close on first vertex within 8 px / double-click / Enter with ≥ 3 vertices else `hint`, Escape discards, presses on polygons add vertices while drawing, drag clamped and emitted on release, rotate around the centroid with Shift snapping to 15°, top-most hit moves, nudging flushed on `keyup`, limits → `limit` — FR-006, FR-007, FR-008, FR-009, FR-011, FR-012, FR-013, FR-018, FR-019, FR-020, FR-021, FR-026, FR-031 · plan «Interaction state machine» · `apps/web/src/app/features/annotations/components/polygon-canvas/interaction.ts`, `interaction.models.ts` (the shapes, so the renderer shares them without the transitions), `.spec.ts` — fb013cf (web 40/40)
- [x] T231 `canvas-renderer.ts` (pure `render(ctx, scene)` over a 2D-context interface; `Path2D` cached in a `WeakMap` by polygon reference and scale) + tests on a fake context: fills and strokes from the palette, a dot per vertex, handle only for the selection, dashed draft segment, `Path2D` reused across frames — FR-006, FR-010, FR-026, FR-028 · plan «Rendering» · `apps/web/src/app/features/annotations/components/polygon-canvas/canvas-renderer.ts`, `.spec.ts` — 69a12d5 (web 16/16)
- [x] T232 — f2f973b (web canvas 11/11 + hit-test 5/5; host `app-polygon-canvas` with an inner `<canvas>`, `touch-action` in SCSS, hit-testing in a pure `hit-test.ts`) · `PolygonCanvasComponent` + tests (stubbed 2D context, `Path2D` backed by `pointInPolygon`, `ResizeObserver` from `test-setup`): inputs `polygons` / `frame` / `selectedId` (model) / `palette` / `config`, outputs `polygonDrawn` / `polygonMoved` / `polygonRotated` / `hint` / `limitHit`; host `<canvas tabindex="0" role="application" aria-label>` with `touch-action: none`; `ResizeObserver` → `displaySize`, `devicePixelRatio` scaling, Pointer Events with `setPointerCapture`, `pointercancel` → cancel, keyboard nudging, rAF scheduler with a dirty flag — FR-006, FR-018, FR-020, FR-023, FR-024, FR-025, FR-028, FR-030, FR-031 · plan «Components» · `apps/web/src/app/features/annotations/components/polygon-canvas/polygon-canvas.component.{ts,scss}`, `.spec.ts`

## Dialog

- [x] T240 — e478ecc (web 4/4; the count is plain text, the dialog announces it once) · `EditorToolbarComponent` + tests: `count` / `angle` / `hint` / `hasSelection` inputs, `deleteSelected` / `removeAll` outputs, angle readout and count as `aria-live` — FR-021, FR-027, FR-029, FR-032 · `apps/web/src/app/features/annotations/components/editor-toolbar/`
- [x] T241 — 8fa90e5 (web dialog 11/11; whole web suite 464/464; editor chunk 20 kB lazy, initial 379 kB) · `PolygonEditorDialogComponent` (lazy) + tests with `provideMockStore`: `MAT_DIALOG_DATA { result }`, figure with `aspect-ratio` from the frame or 4:3, `<img ngSrc fill priority>` with `(load)` → `frameMeasured` and `(error)` → error overlay with "Try again" (`?r=n`), loading overlay, polygons untouched on error, delete and remove-all (via `ConfirmDialogComponent`) flows, `LiveAnnouncer` on count change, Tab order canvas → delete → remove all → close, Escape precedence (draft → selection → close), `.app-polygon-editor` panel class in `styles.css` — FR-001, FR-002, FR-003, FR-004, FR-005, FR-011, FR-027, FR-029, FR-032 · plan «Components» · `apps/web/src/app/features/annotations/components/polygon-editor-dialog/`, `apps/web/src/styles.css`

## e2e

- [x] T250 — 776da85 (e2e 10 tests × desktop + Pixel 7, 20/20; run twice with the whole suite 176/176; the run found two product bugs fixed first in e985fcb — no keyboard selection for SC-007, and on a phone the dialog jumped under the finger) · `e2e/annotations.e2e-spec.ts` (NASA mocked with a 400×300 test image; `localStorage` and canvas pixel probes for assertions): SC-001 (the three reference shapes with `page.mouse`), SC-002 (close, reopen → identical), SC-003 (viewport 1 280 → 600, vertices over the same points), SC-005 (rotation keeps the centroid within 1 px), SC-006 (reload keeps polygons), SC-007 (touch context; keyboard select / nudge / rotate / delete; axe on the open dialog), SC-008 (no layout shift after `load`) — SC-001, SC-002, SC-003, SC-005, SC-006, SC-007, SC-008 · `apps/web/e2e/annotations.e2e-spec.ts`
- [x] T251 — f9a20ea (production build: drag p95 17.8 ms, rotate p95 17.1 ms, max 18.4 ms; no dropped frame) · Perf measurement: a Playwright trace while dragging with 20 polygons × 50 vertices; 95 % of frames under 16.7 ms (vsync-bound reading as in the typeahead plan) — SC-004 · `apps/web/e2e/perf/polygons.perf-spec.ts`, `README.md`

## Docs

- [x] T260 — c7c9b43 · README feature row and a "polygon editor" paragraph (image pixels + frame as the coordinate system, rotation around the centroid, transient state outside the store); plan § As built; `docs/specs/README.md` row — `README.md`, `docs/specs/annotations/polygon-editor/plan.md`
- [x] T261 — c7c9b43 (MatDialog restores focus to the result listbox, which holds the focus for the rows — e2e FR-004 and SC-007) · `HANDOFF.md`: decisions, deviations, known issues, environment traps; verify whether `MatDialog` restores focus to the row (plan «Keyboard and focus»)

## Verification

- [x] T270 — counts on each task above; web unit 468/468 and e2e 88/88 at T271 · Targeted tests of the touched files
- [x] T271 — `pnpm verify` green: web unit 468/468, api 1/1 + e2e 1/1, web e2e 88/88, initial 380 kB raw / 102 kB, editor chunk 20 kB lazy · `pnpm verify` once at the end — web unit N/N, web e2e N/N, api unit N/N, build within budget (the dialog is a lazy chunk)
- [x] T272 — c70c2c2 (web 476/476, e2e 88/88, `pnpm verify` green) · typescript-reviewer Approve (no CRITICAL/HIGH; LOW live angle readout → normalised); silent-failure-hunter CRITICAL `openViewer` died on a failed chunk or a throwing `dialog.open` → `catchError` with log + announcement, MEDIUM null 2D context → logged once, LOW `randomUUID` refusal → logged once; security-reviewer HIGH no per-image cap on load → top-of-stack cap in `toSnapshot`, MEDIUM `__proto__`-style ids → refused in the schema, LOW sub-pixel frame → `gte(1)` · `/review` — findings fixed or answered
- [x] T273 — `.qa/reports/2026-12-03-2310-annotations-polygon-editor.md`: 5 BUG (2 Medium, 3 Low) fixed with tests first in f97d719 (web unit 480/480, e2e 192/192 over two runs); 2 SPEC-GAP to the owner; re-test `.qa/reports/2026-12-03-2332-annotations-polygon-editor-retest.md`: the 5 BUG confirmed fixed, 2 new (Medium: Escape kept by a selection; Low: the hint did not name deleting) fixed with tests first in 168ef6a (web unit 482/482, e2e 196/196 over two runs); second re-test `.qa/reports/2026-12-03-2356-annotations-polygon-editor-retest-2.md`: the 2 BUG confirmed fixed, 1 new (Medium: the rotation handle cut off near the top edge) fixed with tests first in fd3063a; the full suite then caught a keyboard-nudge race (7eea5fa) and two test-isolation faults (9674392); `pnpm verify` green: web unit 486/486, e2e 100/100, initial 380 kB; merged to `main` on the owner's go · `/qa docs/specs/annotations/polygon-editor/spec.md` — report path, BUGs fixed and re-tested

## Change 2026-12-03 — QA SPEC-GAPs decided by the owner

Owner, on SPEC-GAP 1 (`.qa/reports/2026-12-03-2310-annotations-polygon-editor.md`,
preview-only dimensions): "Yes, take it from the preview". On SPEC-GAP 2 (Escape
order, hint lifetime, a second click near the only vertex): "(1) keep,
(2)(3) fix". Changed in the spec: FR-002, FR-004, FR-007, FR-009
(User Story 1 scenario 4, User Story 2 scenarios 4, 5 and the new 9, Edge
Cases). Branch: `fix/polygon-editor-spec-gaps`.

- [x] T280 `SearchImage.aspect` from the chosen link, else the largest sized link of the item; the dialog reserves frame → `aspect` → 4:3; e2e fixture `sizedOnlyOnPreview` and a no-layout-shift scenario for a picture sized only on its preview, seen failing (figure resized on load) before the fix — FR-002 · `apps/web/src/app/features/search/data/search.models.ts`, `nasa-images.mapper.ts`, `apps/web/src/app/features/annotations/components/polygon-editor-dialog/`, `apps/web/e2e/fixtures/nasa.ts`, `apps/web/e2e/annotations.e2e-spec.ts` — bbc3952 (web mapper + dialog + effects 44/44; e2e annotations + search 58/58)
- [x] T281 Escape order written into FR-004 / FR-009 (no code change; tests renamed to the dated FRs); a press near the first vertex closes only from three vertices, below that it adds a vertex; a refused close marks the draft `hinted` and the next added vertex emits `hint { text: null }` — FR-004, FR-007, FR-009 · `apps/web/src/app/features/annotations/components/polygon-canvas/interaction.ts`, `interaction.models.ts`, `polygon-canvas.component.ts`, `.spec.ts`s, `apps/web/e2e/annotations.e2e-spec.ts` — dc39c76 (web interaction + canvas + dialog 77/77; e2e annotations + search 60/60 on two runs)
- [x] T282 Spec FRs marked `(changed 2026-12-03)`, plan § As built and § Interaction state machine, this section, HANDOFF Done — docs/CLAUDE.md rule 11 · web unit 491/491, `pnpm --filter web lint` and `typecheck` green
- [x] T283 — `.qa/reports/2026-12-04-0025-annotations-polygon-editor-retest-3.md`: 0 BUG at 7ef6162; the changed FR-002, FR-004, FR-007, FR-009 confirmed; 3 new SPEC-GAP to the owner · QA re-test of the changed FRs (`/qa docs/specs/annotations/polygon-editor/spec.md`) — after the current QA run

## Change 2026-12-04 — two vertices and a click on the first

Owner, following up SPEC-GAP 2 (`HANDOFF.md` § Decisions, 2026-12-04): "Ignore
a click on the first point at 2 points, with a hint" — with two vertices, a click on
or near the first vertex adds nothing and shows the three-points hint. Changed
in the spec: FR-007 (User Story 2 scenarios 4 and 9, Edge Cases). Branch:
`fix/polygon-editor-two-vertices`.

- [x] T290 With exactly two vertices a press within the close tolerance of the first goes to `closeDraft` (no vertex, `hinted`, three-points hint); one vertex unchanged, three and more close unchanged; unit tests seen failing first, the 2026-12-03 test that added a third vertex there replaced; e2e scenario — FR-007 · `apps/web/src/app/features/annotations/components/polygon-canvas/interaction.ts`, `interaction.spec.ts`, `apps/web/e2e/annotations.e2e-spec.ts`, spec FR-007, plan § Interaction state machine, § Edge cases, § As built — fd8437f (web interaction 45/45, seen failing 2/45 first; whole web suite 500/500; e2e annotations 38/38; `pnpm --filter web lint` and `typecheck` green)
- [x] T292 FR-005 had no test that names it (docs-hygiene audit: an earlier rename dropped it from the Escape test's title) — e2e: one polygon closed, a second started with two points, the viewer closed with its close button (not Escape), reopened: storage and painted pixels show only the closed polygon — FR-005 · `apps/web/e2e/annotations.e2e-spec.ts` — d394f86 (e2e annotations 40/40; FR-005 and FR-007 2026-12-04 scenarios 12/12 with `--repeat-each 3`; `pnpm --filter web lint` and `typecheck` green)
- [x] T291 QA re-test of FR-007, FR-020 and FR-029 — `.qa/reports/2026-12-04-0124-annotations-polygon-editor-retest-4.md` at 86cca27: FR-007, FR-020, FR-029 confirmed; 1 BUG (Low, limit hint) fixed by T295; 1 SPEC-GAP to the owner

## Change 2026-12-04 — QA re-test 3 spec gaps

Owner (`HANDOFF.md` § Decisions, 2026-12-04): "Add the rule to FR-020";
"Average of the vertices"; "It replaces; add it to the spec". Changed in the spec: FR-020,
FR-029, Edge Cases. Branch: `fix/polygon-editor-zero-area`.

- [x] T293 A polygon with no area turns around the vertex mean on images of any size: the zero-area test in `centroid` becomes relative to the sum of the shoelace terms; unit tests for a 42-point there-and-back zigzag on a 4000×3000 image (seen failing: centre at y = -585) and a thin real trapezoid — c047944 · annotations unit 189/189, web lint and typecheck green
- [x] T294 Spec FR-020 (handle below the centre without room above; zero-area centre), FR-029 (a limit hint takes the action hint's place), Edge Cases; plan § Edge cases; HANDOFF Decisions and Done — 1feac8f

## Change 2026-12-04 — QA re-test 4

Branch: `fix/polygon-editor-limit-hint`.

- [x] T295 [BUG · Low] the limit hint followed the last refused press: no text at 20 polygons, and "at most 20 polygons" stayed after Remove all. The dialog derives the polygon-limit text from the count; the vertex limit shows on the 50th vertex and leaves with the draft — 79c21b3 · unit tests seen failing (5), annotations unit 196/196, web lint and typecheck green
- [x] T296 Plan § Edge cases «Limits», this section, HANDOFF Done — b77ea1d
- [x] T298 [SPEC-GAP → owner: "Frame and handle on top"] the selected polygon's outline, dots and handle are drawn above every polygon; fills keep their order (FR-026, changed 2026-12-04) — 9dbabbe · renderer test seen failing, annotations unit 197/197, web lint and typecheck green; spec FR-026, plan § Edge cases — this commit

## Change 2026-12-04 — QA re-test 5

Owner, on the SPEC-GAP (a move after rotation left a vertex outside): "The shift does not make it worse". Branch: `fix/polygon-editor-move-outside`.

- [x] T299 `clampDelta` allows per axis `[min(0, −min), max(0, size − max)]`: no vertex goes further out than at the start of the move, and a move back in goes exactly as asked (FR-019, changed 2026-12-04) — 226d759 · geometry tests seen failing (4), annotations unit 201/201, web lint and typecheck green; spec FR-019 and Edge Cases, plan § Edge cases, HANDOFF — this commit
- [x] T300 QA re-test of FR-019 — `.qa/reports/2026-12-04-1937-annotations-polygon-editor-retest-6.md` at 134549d: 0 BUG, 0 SPEC-GAP; FR-019 confirmed and the full plan re-run clean
- [x] T297 QA re-test of FR-011, FR-026 and FR-029 — `.qa/reports/2026-12-04-0212-annotations-polygon-editor-retest-5.md` at e51abfc: 0 BUG; BUG-1 fixed and FR-026 confirmed; 1 new SPEC-GAP (a move after rotation pushed a vertex outside) to the owner

## Change 2026-12-07 — how to finish a polygon

Owner: "it is worth adding … how to save a polygon, Enter for example"; "Static + while drawing". Branch: `feat/annotations-finish-hint`.

- [x] T301 The action line names Enter, a double-click and the first point and says a closed polygon is saved at once; while drawing it says what finishes or discards the draft (fewer than three vertices / from three); a refused-close or limit hint still wins — FR-029 (changed 2026-12-07) · `polygon-canvas.component.ts` (`draftSize` output), `polygon-editor-dialog.component.ts`, `editor-toolbar.component.ts` — 6ad6089 (docs da2ef36; phone room 2ccd45a) — canvas, dialog and toolbar 4 new unit tests, e2e FR-029 journey (desktop and Pixel 7); `pnpm verify` green: web unit 1688/1688, api 354/354 + 142/142, contracts 50/50, web e2e 294/294, live 2/2, prebuilt 111/111, `check:deploy`

## Open

- Resolved · `search/query-history` merged to `main` on 2026-12-03; this branch was rebased onto it.
- Resolved · Plan approved by the owner on 2026-12-03 ("plans OK").
