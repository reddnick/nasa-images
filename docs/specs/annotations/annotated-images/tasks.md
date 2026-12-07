---
spec: ./spec.md
plan: ./plan.md
status: Done
owner: '@reddnick'
created: 2026-12-06
updated: 2026-12-07
branch: feat/annotations-annotated-images
---

# Tasks: Annotated Images

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T001 Recipe schemas — FR-001 · apps/api/src/modules/recipe/recipe.schemas.ts — a1b2c3d`

The owner asked on 2026-12-06 to drop the sentence "Results appear as you
type — no button, no Enter." and to add a button next to "Clear history"
"so you know where polygons are already saved" — clarified as a panel of
every image with polygons that opens the viewer (`handoff/decisions.md`).
The spec was approved the same day with the answers to Q1–Q8 and the two
ordering rules. The owner answered the plan's four choices the same day
(plan «Decisions» D1–D4, ADR-0015); tasks shaped by one name it.

## Hint sentence (typeahead FR-018, prerender FR-001, changed 2026-12-06)

Mirrored, with the owner's words, in
[`search/typeahead-results/tasks.md`](../../search/typeahead-results/tasks.md)
and [`platform/prerender/tasks.md`](../../platform/prerender/tasks.md).

- [x] T900 Tests first: `search.page.spec.ts` "FR-018: idle shows a hint and no list" asserts the title "Search the NASA image library" and the absence of "Results appear as you type"; `scripts/prebuilt-pages.spec.mts` fixture without the sentence, plus a case that `checkSearchPage` refuses a page carrying it — typeahead FR-018, prerender FR-001 · `apps/web/src/app/features/search/pages/search/search.page.spec.ts`, `apps/web/scripts/prebuilt-pages.spec.mts` — 94378f8 (red: page spec 1 failed / 37, node:test 1 failed / 40)
- [x] T901 `hintMessage` is `''` in the idle state; `checkSearchPage` refuses the sentence — typeahead FR-018, prerender FR-001 · `apps/web/src/app/features/search/pages/search/search.page.ts`, `apps/web/scripts/prebuilt-pages.mts` — fff9cd3 (page spec 37/37, node:test 40/40; `hintMessage` removed instead of `''`, deviation)
- [x] T902 Prebuilt e2e: `first-page` asserts the sentence is absent; `takeover` re-run (the hint's box is shorter and must still not move) — prerender FR-001, FR-008 · `apps/web/e2e/prebuilt/first-page.prebuilt-spec.ts`, `apps/web/e2e/prebuilt/takeover.prebuilt-spec.ts` — 0f8d8e1 (prebuilt first-page + takeover 18/18, Chromium and Pixel 7)

## Decisions

- [x] T905 — 0433cb5 (the four answers in `handoff/decisions.md`); folded into plan «Decisions» D1–D4 and ADR-0015 (Proposed) in the next commit · Owner answers plan Q1–Q4 → `handoff/decisions.md`, the plan's sections; an ADR for the search-row slot — plan «Decisions» · `docs/adr/0015-search-row-slot-filled-by-the-route.md`

## Web — data and state

- [x] T910 `NasaImagesApi.lookup(id)` + tests: params (`nasa_id`, `media_type=image`), exact-id match, `null` when absent, schema failure, cache and retry policies; exported through the search index — FR-007, FR-018 (D1) · `apps/web/src/app/features/search/data/nasa-images.api{,.spec}.ts`, `features/search/index.ts` — d3b66a7 (nasa-images.api 12/12; one cache group `nasa_id`, deviation)
- [x] T911 `AnnotatedImageItem`, `ImagesPanelView`, `Lookup` models; `ANNOTATED_IMAGES_CONFIG` token — plan «Data model», «Configuration» · `features/annotations/data/annotated-images.models.ts`, `core/config/annotated-images-config.token{,.spec}.ts` — 6bf69ec (config token 3/3)
- [x] T912 Actions + reducer (lookups, panel open, saved-offline ids) + tests for every action — FR-004, FR-007, FR-019 · `features/annotations/state/annotations.{actions,reducer,reducer.spec}.ts` — 2a9db41 (reducer 36/36, annotations + sync 581/581; three actions/rules beyond the plan, deviation)
- [x] T913 Selectors + tests: grouping by image, order by latest `changedAt` (deleting a polygon does not move an image up), ties by title A–Z, "Untitled image", the loading / empty / ready union, the count — FR-006, FR-008, FR-009, FR-017 · `features/annotations/state/annotations.selectors{,.spec}.ts` — 733cabf (selectors 19/19)
- [x] T914 `lookUpVisible` effect + tests: only visible ids, at most 4 at once, once per session unless failed, none offline — FR-010, FR-019 (D3) · `features/annotations/state/annotations.effects{,.spec}.ts` — f8dc14a (effects 32/32)
- [x] T915 `keepFetchedTitle` effect + tests: a looked-up title is written to an untitled image through the title path and reaches persistence and sync — FR-008 (D2) · same files — 24620d5 (effects 34/34)
- [x] T916 `OfflineStore.savedImageIds()` + `markSavedOffline` effect + tests: ids known when the panel opens offline or the connection drops, cleared within 1 s of `online` — FR-019 · `core/offline/offline-store{,.spec}.ts`, annotations effects — a3d6246 (offline-store 21/21, effects + reducer 72/72)

## Web — opening an image

- [x] T920 `openChosenImage` effect + tests: same dialog config as `openViewer`, the lookup's result or a stand-in from the stored image, `restoreFocus`; never dispatches `resultActivated`, so no phrase gains a use — FR-012, FR-013, FR-014 · annotations effects — 54c813c (effects 41/41)
- [x] T921 `resolveViewerImage` and the dialog: a panel-opened viewer takes its picture from the lookup (`ViewerImageSource.network.image`), "Try again" re-runs a failed lookup, `missing` shows the error; offline as today; `imageLoaded` carries the looked-up URL so PWA saving works — FR-012, FR-016, FR-019 · annotations effects, `components/polygon-editor-dialog/*` — c82de0e (effects + dialog 77/77, annotations 295/295; dialog data `isFromPanel`, deviation)

## Web — control and panel

- [x] T930 `SEARCH_ROW_EXTRA` token, the search page's slot after "Clear history", the provider in `app.routes.ts` — FR-001, FR-002, FR-022 (D4, ADR-0015) · `core/ui/search-row-extra.token.ts`, `features/search/pages/search/search.page.{ts,html,spec.ts}`, `app.routes.ts`, `eslint.config.mjs` if a zone needs it — b4e8388 (search page 40/40; no zone change; the route provider lands with the control, T931)
- [x] T931 `AnnotatedImagesControlComponent` + tests: always shown, name "Images with polygons", `aria-expanded`, inert before the store is hydrated, panel `@defer`red and prefetched on idle — FR-001, FR-003, FR-004, FR-025 · `features/annotations/components/annotated-images-control/*`, `features/annotations/index.ts` — 1e21d7d (control 12/12, annotations + search page 370/370; the route provider of T930 here; no listener before takeover instead of "inert until hydrated", `RowExtraDirective` instead of `NgComponentOutlet` — deviation)
- [x] T932 `AnnotatedImageItemComponent` + tests: thumbnail with reserved box and placeholder, "Needs a connection" placeholder and mark offline, cut title with the full one in the accessible name, "1 polygon" / "N polygons" — FR-007, FR-008, FR-019, FR-021 · `features/annotations/components/annotated-image-item/*` — 823f554 (item 8/8)
- [x] T933 `AnnotatedImagesPanelComponent` + tests: overlay under the field's row, full width at 360 px; loading / empty / list; virtual list with visible ids out; keyboard (Arrow, Home, End, Enter, Space, Escape), focus rules when an item leaves, `focusout` closes except into the viewer, count announced once — FR-005, FR-009, FR-010, FR-011, FR-015, FR-020, FR-021, FR-023 · `features/annotations/components/annotated-images-panel/*` — f6807f0 (panel 15/15; built before T931, which defers it)

## Web — prebuilt page

- [x] T940 `checkSearchPage` requires the "Images with polygons" button + node:test cases — FR-024, prerender FR-001 · `apps/web/scripts/prebuilt-pages{,.spec}.mts` — ad7a4d5 (node:test 42/42; the real build's check ok)
- [x] T941 Prebuilt e2e: the control's box is identical before and after takeover with and without annotated images; the delivered pages carry no image title and no polygon count for a signed-in device with a polygon — FR-024, FR-025, SC-005 · `apps/web/e2e/prebuilt/{takeover,no-personal-data}.prebuilt-spec.ts` — 00e8f5c (prebuilt suite 111/111; it caught hydration replaying a press made before takeover — fixed, deviation)

## e2e

- [x] T950 NASA fixture answers `nasa_id` lookups (found, missing, failing) — plan «API contract» · `apps/web/e2e/fixtures/nasa.ts` — 2fd8ac8 (used by T951–T953)
- [x] T951 User Story 1 and 2: list, counts, order, empty, opening from outside the results, no search made, focus back on the item with the panel open, an image the library lacks — FR-003–FR-016, SC-001, SC-002, SC-004 · `apps/web/e2e/annotated-images.e2e-spec.ts` — e8fc187 (11 journeys × Chromium and Pixel 7, 22/22; SC-002 20/20 openings)
- [x] T952 User Story 3: keyboard only, accessibility audit with the panel open, 360 px with and without "Clear history" — FR-020–FR-022, SC-006, SC-007 · same file — 2791a14 (4 journeys × 2 projects, 8/8; axe: no serious or critical)
- [x] T953 User Story 4: an image annotated on another device, sign-out, expired session, a change arriving while open — FR-011, FR-017, FR-018 · same file (sync mocks) — c4c9efb (4 journeys × 2 projects, 8/8; the file 38/38)
- [x] T954 User Story 5: offline mark, opening a saved and an unsaved image, the mark gone after reconnecting — FR-019 · `apps/web/e2e/pwa/offline.pwa-spec.ts` — 1a882e5 (PWA offline 3/3 in Chromium, the new journey included)
- [x] T955 SC-003: 500 seeded images, first items within 200 ms, 95 % of frames under 16 ms while scrolling — measurement spec on the built output — 9744760: first items median 11–13 ms desktop, 16–18 ms CPU ×4 (first opening 13–20 / 34 ms; target 200); scrolling 500 items: 239 frames, 0 dropped, p95 interval 18.7–19.8 ms (headless rAF jitter — 74–76 % / 71–74 % within one vsync, the same as with no work at all), main-thread work 1.6 ms/frame desktop, 2.3–2.5 ms CPU ×4; 21 of 500 items rendered

## Docs

- [x] T960 Spec and plan match the code (names, files, FRs); the plans touched (typeahead-results «Web», prerender «Build checks», polygon-editor «Effects») updated in the same commits — b8ea69d, 0a733d6 (and each task's own commit; the plan is `Implemented`)
- [x] T961 `handoff/done.md`, `HANDOFF.md` → Now; deviations if any — 56f6795 (Now, three Known issues, the done entry; eight deviations, each with its task's commit)

## Verification

- [x] T970 Targeted tests of the touched files — annotations, search page, nasa api, offline store, scripts (N/N) — annotations 336/336 + control 14/14, search page 40/40, nasa api 12/12, offline store 21/21, config 4/4, node:test prebuilt-pages 42/42
- [x] T971 `pnpm verify` once at the end — web unit N/N, web e2e N/N, prebuilt e2e N/N, pwa e2e N/N, build checks ok — step by step on 7905202, re-run where 6be324f touched shipped code: format, lint, typecheck ok; web unit 1657/1657, web scripts 88/88, api 354/354, contracts 50/50, root scripts 21/21; api e2e 142/142, web e2e 286/286; live 2/2; build ok (`main` 431.38 kB raw); prebuilt 111/111; `check:deploy` ok; `test:e2e:pwa` 38 passed (64 skipped by browser, as before)
- [x] T972 `/review` — findings fixed or answered — owner 2026-12-07 "fix all" (no CRITICAL; 2 HIGH, 4 MEDIUM, 1 LOW): 3eb5cd1 (HIGH 2), 56e0ed7 (HIGH 1), fc26cc2 (MEDIUM 3), 711319f (MEDIUM 4), c0c0e54 (MEDIUM 5), 0cf0c0b (MEDIUM 6, LOW 7); verify green again (web unit 1666/1666, web e2e 286/286, prebuilt 111/111, pwa 38 passed); SC-003 changed in the spec (owner: "Accept")
- [x] T973 `/qa docs/specs/annotations/annotated-images/spec.md` — report path, BUGs fixed and re-tested — first run `.qa/reports/2026-12-07-annotations-annotated-images.md` (on 7db3d69): 4 BUG fixed, each with its test first — BUG 1 65b6f01 (saved thumbnails offline, PWA journey), BUG 2 2badd77 (whitespace-only title), BUG 3 c2122d1 (overscroll, live announcer's height), BUG 4 95c5eaa (Escape as the viewer appears); SPEC-GAP answered (owner: "Yes, save it", 6e8b430: FR-019 and PWA FR-011 changed 2026-12-07, copied to `.qa/specs/`). re-test `.qa/reports/2026-12-07-annotations-annotated-images-retest.md`: 0 BUG, every finding fixed; its SPEC-GAP (a saved title of `""` dropped the image with its polygons) answered by the owner, "Treat \"\" as a missing title" — COMMIT_PLACEHOLDER (storage 22/22, e2e journey 2/2)

## Open

- ~~Plan approval~~ — approved 2026-12-06 ("Approved, implementation after the deploy", `handoff/decisions.md`).
- ~~ADR-0015 `Proposed`~~ — `Accepted` 2026-12-07 with the review's fixes (owner: "fix all", the ADR accepted with this merge).
- ~~SC-003's frame target~~ — owner 2026-12-07: "Accept"; the spec's SC-003 (changed 2026-12-07) is measured as no dropped frames plus main-thread work per frame.
