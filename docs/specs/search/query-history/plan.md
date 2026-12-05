---
spec: ./spec.md
tasks: ./tasks.md
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-03
related-adrs: [ADR-0001, ADR-0002, ADR-0005]
---

# Plan: Query History

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Summary

Query history is a second NgRx feature inside the `search` domain
(`features/search/state/history.*`, ADR-0002), registered on the **search
route** next to the typeahead's state — the route's injector exists before
the page renders, so the history is hydrated from storage before the first
keystroke (FR-021) while nothing of it reaches the initial bundle. Remembered phrases are an `@ngrx/entity` collection
keyed by the normalised phrase (FR-001, FR-002); the reducer enforces the
prefix-replacement rule and the LRU cap (FR-003, FR-004). Three effects
feed and drain it: `remember` listens to `searchActions.searchSucceeded`
from the typeahead feature (FR-001, FR-007 of that spec), `weigh` listens
to `searchActions.resultActivated` (FR-006), and `persist` / `hydrate`
talk to `localStorage` through a small storage service (FR-021, FR-022).
Suggestions are **not** store state: a memoised selector exposes a word
index (FR-024), and the search page combines it with the typed text in a
`computed` through pure functions in `data/suggest.ts` (FR-007–FR-013,
FR-023). The suggestion panel is Angular Material's `mat-autocomplete` inside the
existing `SearchBoxComponent` (ADR-0005) (FR-014–FR-018); picking a
suggestion dispatches the typeahead's `inputChanged` with `immediate: true`
so the search starts without the pause (FR-014, FR-017). Removal and
clearing go through the store (FR-019, FR-020) with a shared confirm dialog.

Key decisions:

- **Route registration + explicit hydration action.** History state and
  effects are provided in `search.routes.ts` with the typeahead's; `hydrate`
  emits `hydrated` the moment the route's effects start (a deferred
  one-shot — `rootEffectsInit` never reaches route-level effects), so the
  restore is visible in DevTools and testable, unlike a meta-reducer that
  reads storage on the side. Root registration was the first choice; it
  dragged the whole `features/search` graph (routes, effects, API, Zod,
  `MatDialog`) into the initial bundle through `app.config.ts` → +229 kB
  raw, over the warn budget (see HANDOFF → Deviations, 2026-12-03).
- **Suggestions computed in the component, index in the store.** The
  index (`words` per entry) is recomputed only when entries change
  (selector memoisation, FR-024); ranking a hundred entries per keystroke is
  microseconds and needs no action traffic.
- **All-words matching, no partials** (FR-008, FR-009): every typed word
  must prefix a _distinct_ word of the phrase; a tiny backtracking matcher
  handles the "mo mo" edge case.

## Data model

### `RememberedQuery` (entity, `features/search/data/history.models.ts`)

| Field            | Type                | Constraints                                      | FR             |
| ---------------- | ------------------- | ------------------------------------------------ | -------------- |
| `phrase`         | `string`            | entity id; normalised (`normalisePhrase`), 2–100 | FR-002, FR-005 |
| `words`          | `string[]`          | `splitWords(phrase)`, computed on insert         | FR-005, FR-008 |
| `firstUsedAt`    | `number` (epoch ms) | set on insert                                    | FR-005         |
| `lastUsedAt`     | `number`            | updated on every use; LRU key                    | FR-002, FR-004 |
| `useCount`       | `number`            | ≥ 1; +1 per remembered search                    | FR-002, FR-010 |
| `openCount`      | `number`            | ≥ 0; +1 per image opened from this phrase        | FR-006, FR-010 |
| `lastMatchCount` | `number`            | ≥ 0; `total` of the last completed search        | FR-005         |

### `HistoryState` (NgRx feature `history`)

```ts
interface HistoryState extends EntityState<RememberedQuery> {
  hydrated: boolean; // false until `hydrated` — suggestions wait for it
  lastRemembered: { phrase: string; at: number } | null; // FR-003
}
```

Adapter: `createEntityAdapter<RememberedQuery>({ selectId: q => q.phrase,
sortComparer: false })`; ordering is done in selectors (by `lastUsedAt`).

### Persisted shape (`history.schemas.ts`, key `nasa-search.history.v1`)

```json
{
  "version": 1,
  "entries": [
    {
      "phrase": "moon landing",
      "words": ["moon", "landing"],
      "firstUsedAt": 1764763200000,
      "lastUsedAt": 1764766800000,
      "useCount": 3,
      "openCount": 1,
      "lastMatchCount": 412
    }
  ]
}
```

Zod: `persistedHistorySchema = z.object({ version: z.literal(1), entries:
z.array(rememberedQuerySchema.catch(null)) })` — an invalid entry is
dropped on its own, an invalid envelope yields `[]` (FR-022). `words` is
recomputed on load, never trusted.

`HISTORY_CONFIG` (`core/config/history-config.token.ts`):

| Key                 | Default                    | FR             |
| ------------------- | -------------------------- | -------------- |
| `maxEntries`        | `100`                      | FR-004         |
| `maxSuggestions`    | `8`                        | FR-007, FR-011 |
| `prefixWindowMs`    | `10000`                    | FR-003         |
| `persistDebounceMs` | `250`                      | FR-021         |
| `storageKey`        | `'nasa-search.history.v1'` | FR-021         |

Storage: `localStorage` of the browser profile, through
`core/storage/browser-storage.ts` (`BrowserStorage`: `get`, `set`, `remove`,
`isAvailable`; `inject(DOCUMENT).defaultView?.localStorage`, every call in
`try/catch` — private mode, quota and `SecurityError` degrade to in-memory
only). Shared with `annotations/polygon-editor`. Not an ADR: the spec fixes
"local to the browser", and `localStorage` is the only synchronous option
that is ready before the first keystroke; IndexedDB would force an async
hydration gate for ~10 kB of data.

## API contract

None — no `apps/api` endpoint in tier 1. The only external contract is the
storage key and shape above; `sync/user-data` (tier 2) will add endpoints
and reuse `persistedHistorySchema` as its payload.

## Web

No new route. The feature extends the `/search` page and its route providers (`search.routes.ts`).

### Actions (`history.actions.ts`, `createActionGroup({ source: 'History' })`)

| Action                                   | Who                              | FR                 |
| ---------------------------------------- | -------------------------------- | ------------------ |
| `hydrated({ entries })`                  | hydrate effect                   | FR-021, FR-022     |
| `remembered({ phrase, matchCount, at })` | remember effect                  | FR-001, FR-002     |
| `imageOpened({ phrase, at })`            | weigh effect                     | FR-006             |
| `removed({ phrase })`                    | page ← search box                | FR-019             |
| `matchesLost({ phrase, at, used })`      | unmatched effect                 | Edge Cases, FR-014 |
| `clearRequested()`                       | page ("Clear history" button)    | FR-020             |
| `cleared()`                              | confirmClear effect, after a yes | FR-020             |

### Effects (`history.effects.ts`, functional; registered on the search route)

1. **hydrate** — `defer(() => of(hydrated({ entries: HistoryStorage.load() })))`:
   one emission when the route's effects start, storage read on
   subscription.
2. **remember** — `ofType(searchActions.searchSucceeded)` →
   `remembered({ phrase, matchCount: total, at })`. `searchEmpty` and
   `batchFailed` are not listened to (FR-001).
3. **weigh** — `ofType(searchActions.resultActivated)` →
   `concatLatestFrom(() => store.select(selectPhrase))` → `filter(phrase
is remembered)` → `imageOpened({ phrase, at })` (FR-006).
4. **persist** — `ofType(remembered, imageOpened, matchesLost, removed, cleared)` →
   `debounce(() => merge(timer(persistDebounceMs), PAGE_LEAVE))` (a pending write is flushed at once on `pagehide` or when the tab is hidden, QA re-test BUG-1) → `concatLatestFrom(selectAllEntries)`
   → `HistoryStorage.save(entries)`, `{ dispatch: false }` (FR-021).
5. **unmatched** — `ofType(searchActions.searchEmpty)` → `withLatestFrom(last inputChanged, normalised when immediate)` → `concatLatestFrom(selectAllEntries)` → `filter(phrase is remembered)` → `matchesLost({ phrase })`; the reducer sets `lastMatchCount: 0`; when the empty search came from a chosen suggestion (`used`), it also raises `useCount` and `lastUsedAt` (spec Edge Cases, QA BUG-3; FR-014 changed 2026-12-03).
6. **sync** _(FR-025, 2026-12-03)_ — `HistoryStorage.changes()` (`BrowserStorage.changes(key)`: the `storage` event another document sends for the key, or for a whole-storage clear) → `hydrated({ entries: load() })`; `hydrated` is not persisted, so tabs never ping-pong.
7. **confirmClear** — `ofType(clearRequested)` → `exhaustMap(LazyDialog.confirm(…))` (as built, perf item 4, 2026-12-05: `shared/ui/dialog/lazy-dialog.service.ts` loads `MatDialog` and the confirm dialog on the first question; one that cannot load is a no, logged and announced)
   → `filter(yes)` → `cleared()` (FR-020). The page never opens the dialog
   itself (`apps/web/CLAUDE.md`: effects are the only place that calls a
   dialog).

### Reducer rules (`history.reducer.ts`, `createHistoryFeature(config)`)

- `hydrated` → `adapter.setAll(entries)`, `hydrated: true`.
- `remembered` when the phrase exists → `updateOne`: `useCount + 1`,
  `lastUsedAt: at`, `lastMatchCount` (FR-002).
- `remembered` when new:
  1. prefix rule (FR-003): if `lastRemembered` exists, `phrase.startsWith(
lastRemembered.phrase)`, `at − lastRemembered.at < prefixWindowMs`
     and that entry's `useCount === 1` → `removeOne(lastRemembered.phrase)`;
  2. `addOne` with `words: splitWords(phrase)`, counts `1 / 0`;
  3. LRU cap (FR-004): while `ids.length > maxEntries` → remove the entry
     with the smallest `lastUsedAt` (never the one just added).
     Then `lastRemembered = { phrase, at }` in both branches.
- `imageOpened` → `updateOne`: `openCount + 1`, `lastUsedAt: at`.
- `removed` → `removeOne`; `cleared` → `removeAll`. Both reset
  `lastRemembered` if it pointed at a removed entry.

### Selectors (`history.selectors.ts`)

- `selectHistoryHydrated`, `selectAllEntries` (adapter).
- `selectEntriesByRecency` — sorted by `lastUsedAt` desc (FR-011).
- `selectWordIndex` — `readonly IndexEntry[]` where `IndexEntry = { phrase,
words, weight: useCount + openCount, lastUsedAt }`; memoised, so it is
  rebuilt only when entries change (FR-024).
- `selectHistoryCount` — for the "Clear history" button visibility.

### Suggestion engine (`features/search/data/suggest.ts`, pure)

| Function                             | Behaviour                                                                                                                                                                          | FR                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `splitWords(text)`                   | lower-case, split on `/[^\p{L}\p{N}]+/u`, drop empties                                                                                                                             | FR-008                |
| `matchWords(typed, words)`           | returns `{ wordIndex, prefixLength }[]` assigning each typed word to a distinct phrase word it prefixes (backtracking; ≤ 10 × 10), or `null`                                       | FR-008, FR-009        |
| `rankSuggestions(a, b, typedPhrase)` | exact `phrase === typedPhrase` first, then `weight` desc, then `lastUsedAt` desc                                                                                                   | FR-010                |
| `suggest(index, typedRaw, config)`   | `typed = normalisePhrase(typedRaw)`; no words → first `maxSuggestions` of index by recency (FR-011); else filter by `matchWords`, exclude `phrase === typed` (FR-012), sort, slice | FR-007, FR-009–FR-012 |
| `segments(phrase, match)`            | `{ text, matched }[]` for rendering `<mark>` without `innerHTML`                                                                                                                   | FR-013                |

Result type: `Suggestion = { phrase; segments; weight }`.

### Components

| Component / change                | Kind           | Inputs / outputs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | FR                                    |
| --------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `SearchPage` (changed)            | container      | `typed = signal('')` from the box; `index = store.selectSignal(selectWordIndex)`; `suggestions = computed(() => suggest(index(), typed(), cfg))`; handles `suggestionPicked` → `searchActions.inputChanged({ raw, immediate: true })`; `suggestionRemoved` → `historyActions.removed`; "Clear history" button (visible when `selectHistoryCount() > 0`, beside the field so the suggestion panel — which spans the field only — never covers it; icon-only below `sm`) → `historyActions.clearRequested` (the confirmClear effect opens `ConfirmDialogComponent` and dispatches `cleared` on a yes); `panelToggled` → `suggestionsOpen` signal that hides the hint                                                                                                                               | FR-014, FR-017, FR-019, FR-020        |
| `SearchBoxComponent` (changed)    | presentational | `+ suggestions: Suggestion[]` input; `+ suggestionPicked(phrase)`, `suggestionRemoved(phrase)` outputs; `<input matInput [matAutocomplete]="panel">` + `<mat-autocomplete #panel>` with one `<mat-option>` per suggestion rendering `SuggestionComponent`; panel opens on focus and whenever `suggestions().length > 0`; `(optionSelected)` → `suggestionPicked`; Shift+Delete on the active option → `suggestionRemoved`; `+ panelToggled(boolean)` from the panel's `opened` / `closed`; Arrow Down emits the existing `arrowDown` only when the panel is closed or there are no suggestions — decided on the host element after the trigger ran: `event.defaultPrevented` means the panel moved its highlight, otherwise the box closes the panel the trigger just re-attached and hands over | FR-007, FR-011, FR-013–FR-016, FR-018 |
| `SuggestionComponent` (new)       | presentational | `suggestion` input; renders `segments` with `<mark>`; a "remove" icon hit area (`title="Remove '<phrase>' from history"`, `aria-hidden="true"`, deliberately **not** a button — any focusable control inside an option is "nested interactive" for axe, even with `tabindex="-1"`; assistive technology gets Shift+Delete, named in the panel's label); the click is caught on the host and stopped before the option; `removed` output                                                                                                                                                                                                                                                                                                                                                          | FR-013, FR-019                        |
| `ConfirmDialogComponent` (shared) | presentational | opened with `LazyDialog.confirm` (loaded on the first question, perf item 4), `MAT_DIALOG_DATA { title, message, confirmLabel }`; returns `boolean`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | FR-020                                |

Accessibility (FR-018): `mat-autocomplete` provides `role="combobox"` /
`aria-expanded` / `aria-activedescendant` on the input and `role="listbox"`
on the panel; the box announces "N suggestions" through `LiveAnnouncer`
when the count changes (throttled to one announcement per change, not per
keystroke when the count is unchanged).

Keyboard (FR-015, FR-016): handled by the autocomplete — Arrow Up/Down
move the active option, Enter selects, Escape closes without changing the
input, blur closes. The typeahead's Arrow-Down-into-results keeps working
when the panel is closed (see the box above).

UI states: the panel is simply absent when there are no suggestions; the
page's "minimum length" hint is hidden while the panel is open (spec Edge
Cases). No loading or error state — the data is local and synchronous.

## File structure

Files that appear or change — the PR breakdown unit:

```
apps/web/src/app/
├── app.config.ts                                   # + provideState(historyFeature), provideEffects(historyEffects), HISTORY_CONFIG
├── core/
│   ├── config/history-config.token.ts              # HISTORY_CONFIG + DEFAULT_HISTORY_CONFIG
│   └── storage/browser-storage.ts (+ .spec.ts)     # safe localStorage wrapper (shared with annotations)
├── shared/ui/confirm-dialog/confirm-dialog.component.{ts,html,scss} (+ .spec.ts)
└── features/search/
    ├── index.ts                                    # + historyFeature, historyEffects (for app.config), RememberedQuery
    ├── data/
    │   ├── history.models.ts                       # RememberedQuery, IndexEntry, Suggestion
    │   ├── history.schemas.ts                      # persistedHistorySchema (Zod)
    │   ├── history-storage.ts (+ .spec.ts)         # load(): RememberedQuery[]; save(entries)
    │   ├── words.ts (+ .spec.ts)                   # splitWords
    │   └── suggest.ts (+ .spec.ts)                 # matchWords, rankSuggestions, suggest, segments
    ├── state/
    │   ├── history.actions.ts
    │   ├── history.reducer.ts (+ .spec.ts)         # createHistoryFeature(config), adapter
    │   ├── history.selectors.ts (+ .spec.ts)
    │   └── history.effects.ts (+ .spec.ts)
    ├── pages/search/search.page.{ts,html,scss} (+ .spec.ts)   # changed: suggestions, clear history
    └── components/
        ├── search-box/search-box.component.{ts,html,scss} (+ .spec.ts)   # changed: autocomplete panel
        └── suggestion/suggestion.component.{ts,html,scss} (+ .spec.ts)
apps/web/e2e/history.e2e-spec.ts
```

Depends on `search/typeahead-results` being implemented first: `searchActions`
(`searchSucceeded`, `resultActivated`, `inputChanged` with `immediate`),
`selectPhrase`, `normalisePhrase`, `SearchBoxComponent`, `SearchPage`.

## Configuration

| Variable                    | App | Description                   | Required | Default                  |
| --------------------------- | --- | ----------------------------- | -------- | ------------------------ |
| `HISTORY_CONFIG.storageKey` | web | `localStorage` key, versioned | yes      | `nasa-search.history.v1` |

No environment variables, no secrets.

## Edge cases & security

- **Hydration before use.** `selectWordIndex` returns `[]` until
  `hydrated`; `remembered` before hydration is still applied, and
  `hydrated` uses `setAll`, so an entry remembered in the first 50 ms would
  be overwritten — the `hydrate` effect emits synchronously when the
  route's effects start, before any search can complete (a search needs 300 ms
  - network), so this cannot happen in practice; a reducer test pins the
    `setAll` semantics anyway.
- **Storage unavailable** (private mode, quota, disabled): `BrowserStorage`
  returns `null` / `false`; the app runs in-memory; nothing is shown to the
  user (FR-022).
- **Corrupted payload**: envelope invalid → `[]`; entry invalid → that
  entry dropped; a `version !== 1` → `[]` (a future migration replaces
  this).
- **Two tabs**: last writer wins at the 250 ms debounce; no merge (spec Out
  of Scope). The `storage` event is not listened to.
- **Late success**: `searchSucceeded` for phrase A arriving after the user
  typed B is still remembered — A did produce results.
- **Prefix rule across reload**: `lastRemembered` is not persisted, so the
  rule only applies within a session (acceptable: the window is 10 s).
- **Phrase bounds**: phrases come from the typeahead already normalised and
  capped at 100; the Zod schema repeats `min(2).max(100)` on load.
- **"mo mo"** (spec Edge Cases): `matchWords` assigns distinct words, so
  "moon" does not match and "moon mode" does.
- **Remove control inside an option**: the button stops `click`
  propagation and is `tabindex="-1"` (the option is the focusable unit);
  Shift+Delete is the keyboard path (FR-019).
- **XSS**: phrases are user-typed strings rendered through interpolation and
  `<mark>` segments; no `innerHTML`; `aria-label`s are built by
  interpolation too.
- **Logging**: a storage failure is reported once through the global
  `ErrorHandler` at `warn` level in development; nothing leaves the browser.

## Verification

- **Unit (Vitest):**
  - `words.spec.ts` — FR-008: splitting, punctuation as separator, case.
  - `suggest.spec.ts` — FR-007–FR-013: any-order match ("ro ma" →
    "mars rover"), distinct-word rule ("mo mo"), partial match excluded,
    exact phrase first then weight then recency, empty typed → recent 8,
    current phrase excluded, segments with correct ranges, limit 8.
  - `history.reducer.spec.ts` — FR-001–FR-006: insert, update on repeat,
    prefix replacement inside / outside the window and for `useCount > 1`,
    LRU eviction at 101 (least recently _used_), `imageOpened` weight,
    `removed`, `cleared`, `hydrated` `setAll`.
  - `history.selectors.spec.ts` — FR-010, FR-011, FR-024: recency order,
    index memoisation (same reference when entries unchanged).
  - `history.effects.spec.ts` (marbles) — FR-001, FR-006, FR-021: remember
    only on `searchSucceeded`, weigh only when the phrase is remembered,
    persist debounced to one write for a burst, hydrate on init.
  - `history-storage.spec.ts`, `browser-storage.spec.ts` — FR-021, FR-022:
    round-trip, corrupted JSON, invalid entry dropped, storage throwing.
  - `search-box.component.spec.ts` (extended) — FR-013–FR-016, FR-018:
    panel renders suggestions with `<mark>`, Enter picks, Escape closes
    and keeps the input, Shift+Delete removes, Arrow Down with closed panel
    emits `arrowDown`, live announcement on count change.
  - `suggestion.component.spec.ts` — FR-013, FR-019.
  - `search.page.spec.ts` (extended) — FR-014, FR-017, FR-019, FR-020:
    pick dispatches `inputChanged` with `immediate`, remove dispatches
    `removed`, clear asks for confirmation then dispatches `cleared`.
  - `confirm-dialog.component.spec.ts` — FR-020.
- **e2e (Playwright, `apps/web/e2e/history.e2e-spec.ts`, NASA mocked):**
  SC-001 (moon / xqzv / mars / moon → two entries, "moon" ×2, read from
  `localStorage`), SC-002 ("land moo" → "moon landing" first), SC-004
  (reload keeps entries and order), SC-005 (no duplicates after pick /
  remove / reload), SC-006 (pick → results without the pause: request
  within 100 ms), SC-007 (keyboard-only pick, remove, clear; axe scan).
- **Performance (SC-003):** a unit benchmark in `suggest.spec.ts` with 100
  entries × 20 keystrokes asserts < 50 ms per call on CI hardware.
- **Manual / QA:** `/qa docs/specs/search/query-history/spec.md`

## As built (2026-12-03)

Differences from the tree above, recorded as the code landed (docs/CLAUDE.md rule 10):

- `history.reducer.ts`: `createHistoryReducer(config)` + `createFeatureSelector`, like the search reducer; no `createFeature`.
- `historyActions.clearRequested()` + the `confirmClear` effect replace the page opening the dialog — see HANDOFF → Deviations.
- History state and effects are registered on the search route, not at the root (`pnpm verify` showed the root registration pulling the whole domain into the initial bundle: 602 kB raw, over the 600 kB warn budget); `hydrate` is a deferred one-shot instead of `ofType(rootEffectsInit)`.
- `SearchBoxComponent` gained a `panelToggled(boolean)` output; the page hides the hint while the panel is open through it.
- Arrow Down is decided on the box's host element after the autocomplete trigger ran (`event.defaultPrevented`), not by reading `panelOpen` before — the trigger re-attaches a closed panel on Arrow Down, so the order of the two listeners would otherwise matter.
- The "remove" control inside an option is a titled, `aria-hidden` hit area, not a button (axe `nested-interactive`); the panel's label names Shift+Delete.
- The "Clear history" button sits beside the field (icon-only below `sm`), because the panel covered it when it sat below.
- `e2e/history.e2e-spec.ts` seeds `localStorage` through `addInitScript` only when the key is absent (the script re-runs on reload); SC-006 is measured inside the page with a `PerformanceObserver` from the click to the request start (< 100 ms; the pause would add 300).
- The field's role is `combobox` now (`mat-autocomplete`), so the typeahead's e2e locators moved from `searchbox` to `combobox`.
- Review (2026-12-03): `data/history-cap.ts` (`keepMostRecentlyUsed`) is the one FR-004 rule for the reducer's `hydrated` branch and `HistoryStorage.load()` — a stored history over the cap keeps its most recently used entries; `HistoryStorage.save()` never throws and returns whether the write reached the profile; `BrowserStorage` logs the first refused read, write, removal or unreachable storage of the session; `matchWords` returns early when more words are typed than the phrase has (the backtracking was factorial); `rememberedQueryDtoSchema` is `z.object` (unknown keys stripped).
- QA (2026-12-03, `.qa/reports/2026-12-03-1950-search-query-history.md`): `historyActions.matchesLost` + the `unmatched` effect (BUG-3); the suggestion host prevents the default of a `mousedown` on the remove hit area so the field keeps the focus (BUG-2); `src/styles.scss` lets `.suggestion-panel .mat-mdc-option .mdc-list-item__primary-text` shrink (`min-width: 0`) — global because the panel lives in an overlay (BUG-1).
- QA re-test (2026-12-03, `.qa/reports/2026-12-03-2007-search-query-history-retest.md`): `core/lifecycle/page-leave.token.ts` (`PAGE_LEAVE`: `pagehide` or `visibilitychange` → hidden) flushes the persist debounce; `openConfirm` answers from `beforeClosed()` (the decision) instead of `afterClosed()` (after the exit animation), so a clear followed by a reload is kept.
- Owner's spec changes (2026-12-03, after the second re-test): the reducer's FR-003 rule now runs before the "already remembered" branch, so a refreshed phrase also removes the half-typed one; `rankSuggestions(a, b)` lost its `typedPhrase` argument (FR-010); `cdkFocusInitial` moved to Cancel and the page focuses the field when `selectHistoryCount` drops to 0 (FR-020); `HistoryStorage.load()` normalises with `normalisePhrase` and merges equal phrases (FR-022, injects `SEARCH_CONFIG` for the length limits); the `sync` effect (FR-025).

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: [ADR-0001](../../../adr/0001-file-names-keep-type-suffixes.md),
  [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md),
  [ADR-0005](../../../adr/0005-angular-material-over-primeng-after-licence-change.md)
- Upstream plan: [`search/typeahead-results`](../typeahead-results/plan.md)
- Downstream: `sync/user-data` (tier 2) reuses `persistedHistorySchema`
