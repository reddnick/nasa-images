---
spec: ./spec.md
plan: ./plan.md
status: Done
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-03
branch: feat/search-query-history
---

# Tasks: Query History

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T112 suggest.ts + tests — FR-008 · apps/web/src/app/features/search/data/suggest.ts — <hash> (web 14/14)`

From the spec's FRs and ADR-0002: only meaningful typeahead queries (those
that returned results) are saved in the NgRx store through the entity
adapter, and past queries are suggested for later searches, matched word by
word. For the user: phrases that produced
results are remembered, suggested by word prefixes in any order as they
type, picked with Enter or a click, removed one by one or cleared, and kept
across reloads. Second feature of tier 1; depends on
`search/typeahead-results` (actions `searchSucceeded`, `resultActivated`,
`inputChanged` with `immediate`, `selectPhrase`, `normalisePhrase`,
`SearchBoxComponent`, `SearchPage`). Branch: `feat/search-query-history`.

Order: Core → Data → State → UI → e2e. Every code task carries its
`.spec.ts`; the test is written first and names the FR in its `it(...)`.

## Core

- [x] T100 — 3ccfcad (web 4/4) · `BrowserStorage` + tests: `get` / `set` / `remove` / `isAvailable` over `inject(DOCUMENT).defaultView?.localStorage`, every call in `try/catch`, degrades to in-memory when storage throws or is missing — FR-021, FR-022 · plan «Data model» (Storage) · `apps/web/src/app/core/storage/browser-storage.ts`, `.spec.ts`
- [x] T101 — 3ccfcad · `HISTORY_CONFIG` + `DEFAULT_HISTORY_CONFIG` (`maxEntries` 100, `maxSuggestions` 8, `prefixWindowMs` 10 000, `persistDebounceMs` 250, `storageKey`) — FR-003, FR-004, FR-007, FR-021 · plan «Data model» · `apps/web/src/app/core/config/history-config.token.ts`

## Data

- [x] T110 — 82cd73a (web 4/4) · `splitWords` + tests: lower-case, split on `/[^\p{L}\p{N}]+/u`, drop empties — FR-008 · `apps/web/src/app/features/search/data/words.ts`, `.spec.ts`
- [x] T111 — b752a75 (web 7/7; `z.catch(z.nullable(schema), null)` is the zod/mini way to drop an entry) · `history.models.ts` (`RememberedQuery`, `IndexEntry`, `Suggestion`), `history.schemas.ts` (`persistedHistorySchema`, `zod/mini`, per-entry `catch(null)`, `version: 1`, `min(2).max(100)` on the phrase), `HistoryStorage.load()` / `save()` + tests: round-trip, corrupted JSON → `[]`, invalid entry dropped, `words` recomputed on load, storage throwing — FR-005, FR-021, FR-022 · plan «Data model» (Persisted shape) · `apps/web/src/app/features/search/data/history.models.ts`, `history.schemas.ts`, `history-storage.ts`, `.spec.ts`
- [x] T112 — c5b216f (web 15/15, benchmark slowest call well under 50 ms) · `suggest.ts` + tests: `matchWords` (each typed word prefixes a distinct phrase word, any order — "ro ma" → "mars rover", "mo mo" ≠ "moon"), `rankSuggestions` (exact first, weight desc, recency desc), `suggest` (empty typed → recent 8; current phrase excluded; partial matches excluded; limit 8), `segments` for `<mark>`; a 100-entry × 20-keystroke benchmark under 50 ms per call — FR-007, FR-008, FR-009, FR-010, FR-011, FR-012, FR-013, FR-023 · plan «Suggestion engine» · `apps/web/src/app/features/search/data/suggest.ts`, `.spec.ts`

## State

- [x] T120 — 53fa8e4 (web 13/13) · `history.actions.ts` (`hydrated`, `remembered`, `imageOpened`, `removed`, `cleared`) + `history.reducer.ts` (`createHistoryFeature(config)`, entity adapter keyed by phrase, `lastRemembered`) + tests: insert with counts 1/0, repeat updates `useCount` / `lastUsedAt` / `lastMatchCount`, prefix replacement inside and outside the 10 s window and for `useCount > 1`, LRU eviction at 101 (least recently _used_), `imageOpened` weight, `removed`, `cleared`, `hydrated` as `setAll` — FR-001, FR-002, FR-003, FR-004, FR-005, FR-006 · plan «Reducer rules» · `apps/web/src/app/features/search/state/history.actions.ts`, `history.reducer.ts`, `.spec.ts`
- [x] T121 — b31e820 (web 4/4) · `history.selectors.ts` + tests: `selectHistoryHydrated`, `selectAllEntries`, `selectEntriesByRecency`, `selectWordIndex` (same reference while entries unchanged), `selectHistoryCount` — FR-010, FR-011, FR-024 · `apps/web/src/app/features/search/state/history.selectors.ts`, `.spec.ts`
- [x] T122 — 3f05435 (web 6/6) · `history.effects.ts` + marble tests: `hydrate` on `rootEffectsInit`, `remember` on `searchSucceeded` only (not `searchEmpty` / `batchFailed`), `weigh` on `resultActivated` when the current phrase is remembered, `persist` debounced to one write per burst — FR-001, FR-006, FR-021 · plan «Effects» · `apps/web/src/app/features/search/state/history.effects.ts`, `.spec.ts`
- [x] T123 — 8d9da8f (web 229/229 together) · Root registration: `provideState(HISTORY_FEATURE_KEY, historyReducer)` + `provideEffects(historyEffects)` in `app.config.ts`; `features/search/index.ts` exports what `app.config` needs — plan «Summary» (root registration) · `apps/web/src/app/app.config.ts`, `apps/web/src/app/features/search/index.ts`

## UI

- [x] T130 — d39254b (web 3/3) · Shared `ConfirmDialogComponent` (`MatDialog`, `MAT_DIALOG_DATA { title, message, confirmLabel }`, returns `boolean`; `openConfirm(dialog, data)` helper resolves `true` only on the confirming button) + tests — FR-020 · `apps/web/src/app/shared/ui/confirm-dialog/`, `shared/index.ts`
- [x] T131 — 32ed193 (web 3/3) · `SuggestionComponent` + tests: `segments` rendered with `<mark>`, "remove" icon button with `aria-label="Remove '<phrase>' from history"` that stops propagation and is `tabindex="-1"` — FR-013, FR-019 · `apps/web/src/app/features/search/components/suggestion/`
- [x] T132 — 04f0f6d (web 18/18; the Arrow Down decision is taken on the host after the trigger ran — `event.defaultPrevented` means the panel moved its highlight) · `SearchBoxComponent` + `mat-autocomplete` + tests: `suggestions` input, `suggestionPicked` / `suggestionRemoved` outputs, panel opens on focus and whenever there are suggestions, `(optionSelected)` → picked, Shift+Delete on the active option → removed, Escape closes without changing the field, Arrow Down emits `arrowDown` only when the panel is closed or empty, "N suggestions" announced once per change — FR-007, FR-011, FR-013, FR-014, FR-015, FR-016, FR-018 · plan «Components» · `apps/web/src/app/features/search/components/search-box/`
- [x] T133 — 0300ae7 (web 46/46 across page, box and effects; deviation: the page dispatches `clearRequested`, the `confirmClear` effect opens the dialog — see HANDOFF → Deviations) · `SearchPage` + tests: `typed` signal, `index = selectSignal(selectWordIndex)`, `suggestions = computed(suggest(...))`, pick → `searchActions.inputChanged({ raw, immediate: true })` and the field shows the phrase, remove → `historyActions.removed`, "Clear history" button (visible when `selectHistoryCount() > 0`) → `ConfirmDialogComponent` → `historyActions.cleared`; the minimum-length hint hides while the panel is open — FR-014, FR-017, FR-019, FR-020 · `apps/web/src/app/features/search/pages/search/`

## e2e

- [x] T140 — 57f402f (web e2e 10 tests × desktop + Pixel 7 = 20/20; with the typeahead suite 46/46; the run found two product bugs fixed first in b88f8d7: the panel covered the Clear button, and axe flags any focusable control inside an option) · `e2e/history.e2e-spec.ts` (NASA mocked, `localStorage` read for assertions): SC-001 (moon / xqzv / mars / moon → two entries, "moon" ×2), SC-002 ("land moo" → "moon landing" first), SC-004 (reload keeps entries and order), SC-005 (no duplicates after pick / remove / reload), SC-006 (pick → request within 100 ms, no pause), SC-007 (keyboard-only pick / remove / clear; axe scan) — SC-001, SC-002, SC-004, SC-005, SC-006, SC-007 · `apps/web/e2e/history.e2e-spec.ts`

## Docs

- [x] T150 — 4c0e44d · README feature row and a short "query history" paragraph; plan § As built; `docs/specs/README.md` row — `README.md`, `docs/specs/search/query-history/plan.md`
- [x] T151 — 4c0e44d · `HANDOFF.md`: decisions, deviations, known issues, environment traps

## Verification

- [x] T160 — counts on each task above; whole web suite 256/256 (27 files) after T140 · Targeted tests of the touched files
- [x] T161 — 871ad58 (`pnpm verify` green: format, lint, typecheck, web unit 257/257, api unit 1/1, api e2e 1/1, web e2e 48/48 on desktop + Pixel 7, build initial 376 kB raw / 101 kB transfer, no budget warning; the first run failed on the app-shell locator (96af7ad), the second showed the root registration at 602 kB → moved to the route (c94c695), the third hit SC-002 flakiness under parallel e2e → workspaces sequential (871ad58)) · `pnpm verify` once at the end
- [x] T162 — fe9d2ad, 0621cde, a6f1a66 (web 269/269 after) · `/review` — three reviewers on `main...HEAD`: typescript-reviewer no CRITICAL/HIGH, 2 MEDIUM (one cap rule → `history-cap.ts`; `onPicked` not setting the model → answered in code: the page owns the model, a set would double-dispatch), 2 LOW (z.object rationale, SC-006 threshold → Known issues); silent-failure-hunter HIGH (`save()` could throw inside the persist effect → never throws, returns the persisted flag), 3 MEDIUM + 2 LOW (`BrowserStorage` logs the first refused read/removal/unreachable storage, announcement `.catch`); security-reviewer MEDIUM (cap not enforced at hydration → load + reducer), 2 LOW (`matchWords` early exit — the red test showed the backtracking was factorial; `z.object`). FR coverage check: FR-017 was the only FR without a test → fe9d2ad
- [x] T163 — `.qa/reports/2026-12-03-1950-search-query-history.md`: 3 BUG (2 Medium, 1 Low) fixed with tests first in 8029fff (web unit 51/51 touched, e2e history 28/28); 1 SPEC-CONFLICT and 3 SPEC-GAP to the owner; re-test `.qa/reports/2026-12-03-2007-search-query-history-retest.md`: the 3 BUG confirmed fixed, 1 new BUG (Medium: a remove or clear right before a reload was lost) fixed with tests first in 6a2a46d (web unit 22/22 touched, e2e history 32/32); second re-test `.qa/reports/2026-12-03-2024-search-query-history-retest-2.md`: 0 BUG, the fast-reload fix confirmed (remove, clear, unload) · `/qa docs/specs/search/query-history/spec.md` — report path, BUGs fixed and re-tested

## 2026-12-03 — QA spec gaps (owner: close all four, drop "exact first", then merge)

Owner's answers to the gaps of `.qa/reports/2026-12-03-2024-search-query-history-retest-2.md`; changed FRs are marked in the spec.

- [x] T170 — a3057e3 (web reducer 17/17) · FR-003 (changed): a refreshed phrase also removes the single-use prefix remembered just before it — reducer + test · `history.reducer.ts`
- [x] T171 — a6ee7e6 (web suggest 16/16) · FR-010 (changed): no "exact first" in the ranking — `suggest.ts` + test
- [x] T172 — 2d54631 (web confirm dialog + page 27/27, e2e history 72/72 run twice) · FR-020 (changed): the confirmation starts on Cancel; after clearing, focus returns to the field — confirm dialog, page + tests, e2e
- [x] T173 — bcb691a (web history storage 12/12) · FR-022 (changed): saved phrases normalised on load, equal ones merged, too short dropped — `history-storage.ts` + tests
- [x] T174 — 30b8265 (web 288/288, e2e history 76/76 run twice) · FR-025 (added): another tab's change re-hydrates the open page — `BrowserStorage.changes`, `sync` effect + tests, e2e with two pages
- [x] T175 — `pnpm verify` green before the review fix (web unit 288/288, e2e 66/66, initial 377 kB); /review of `147e900..HEAD`: HIGH focus effect firing on any empty history → fixed in 7abefc8 (focus only after a clear this page raised), LOW storageArea → fixed in 7abefc8; HIGH sync × pending persist race → answered: it is the spec's stated limit (two tabs changing the history within a quarter of a second), not fixable without merge-with-tombstones; `pnpm verify` green after it (web unit 290/290, e2e 66/66, initial 377 kB); /qa re-test 3 `.qa/reports/2026-12-03-2133-search-query-history-retest-3.md`: 0 BUG, every changed FR confirmed; merged to `main` on 2026-12-03 · `pnpm verify`, `/review` of the delta, `/qa --retest`, merge to `main`

## 2026-12-03 — a chosen phrase that finds nothing (owner: "count a pick as a use")

- [x] T180 — a817633 (web reducer + effects 34/34, e2e history 40/40) · FR-014 (changed): a pick whose search finds nothing raises the use count and last-used time; typed phrases do not — `matchesLost({ phrase, at, used })`, the `unmatched` effect knows the pick, reducer + tests, e2e

## Open

- Resolved · `search/typeahead-results` merged to `main` on 2026-12-03.
- Resolved · Plan approved by the owner on 2026-12-03 ("plans OK").
