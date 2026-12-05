---
id: ADR-0002
title: NgRx Store Over Signal Store
status: Accepted
date: 2026-12-03
deciders: ['@reddnick']
---

# ADR-0002: NgRx Store Over Signal Store

## Context

The starter's `apps/web/CLAUDE.md` describes feature state as a plain
signal store (`<domain>.store.ts`: an `@Injectable()` that owns `signal`s
and exposes methods). The owner's tier 1 assignment (2026-12-03,
`handoff/decisions.md`) is explicit about the alternative: typeahead queries
are saved in an NgRx store through the entity provider, and state is built
from store actions, effects, reducers and selectors. This project is a
reference solution the owner will hold candidates' work against, so the
state layer must match those words, not the starter's preference. The
assignment does not say how state is read in components, nor whether a
facade sits between pages and the store.

## Decision

Feature state lives in NgRx Store (`@ngrx/store`, `@ngrx/effects`,
`@ngrx/entity`, `@ngrx/store-devtools` in dev); components read it through
`store.selectSignal()` and dispatch actions directly, with no facade.

Each domain's `state/` folder holds `<domain>.actions.ts` (`createActionGroup`),
`<domain>.reducer.ts` (`createFeature` + `createReducer`, entity collections
via `createEntityAdapter`), `<domain>.selectors.ts` and `<domain>.effects.ts`
(functional `createEffect`), registered with `provideState` / `provideEffects`
on the feature's lazy route. Pages keep the role the starter gives them —
read signals, forward events — but the injectable they talk to is `Store`.
Transient UI state that no other component needs (a polygon being drawn, a
drag in progress, hover) stays in component signals and reaches the store
only when it becomes a fact (`pointerup`, polygon closed). The store holds
only serializable data; `runtimeChecks` for state and action serializability
are on in development.

## Consequences

- ✅ Matches the assignment word for word: actions, effects, reducers, selectors,
  entity adapter — a reviewer can point at each.
- ✅ Actions are an audit log: Redux DevTools shows why a query was saved or
  a polygon moved, which is what the owner wants to understand in detail.
- ✅ The typeahead pipeline (`debounceTime` → `distinctUntilChanged` →
  `switchMap`) becomes one effect — a testable stream, not logic spread
  over a component.
- ✅ `createEntityAdapter` gives O(1) upsert by id and a sorted `ids` list for
  free; `selectSignal` keeps the zoneless, OnPush rendering model intact.
- ⚠️ Four to five files per domain instead of one; every state change needs
  an action, so cheap local state must be kept out of the store deliberately.
- ⚠️ Deviates from `apps/web/CLAUDE.md` → Layers; that section and the
  `state/` line in Structure must be rewritten before the first feature.
- 💸 Learning curve for anyone comparing candidates' signal-based solutions
  against this one; the reference must explain the mapping in its README.
- 💸 `@ngrx/*` majors track Angular majors — an Angular upgrade now waits for
  NgRx.
- 💸 Serializability rules out `Path2D`, `Date` and class instances in state;
  derived objects are rebuilt in selectors or component memos.
- 💸 Tests need `provideMockStore` / `MockStore` and marble tests for
  effects, on top of the `HttpTestingController` the starter already uses.

## Alternatives considered

- **Plain signal store (the starter's default)** — rejected: contradicts
  the assignment's explicit NgRx actions, effects, reducers and selectors;
  the reference would not demonstrate what it asks candidates for.
- **`@ngrx/signals` SignalStore with `withEntities`** — rejected: it is
  NgRx by package name only; it has no actions, reducers or effects in the
  sense the assignment uses, so a reviewer could fairly say the requirement was
  dodged.
- **NgRx Store behind a facade service per domain** — rejected: hides which
  actions a page dispatches, adds a layer the assignment does not ask for, and
  the starter's "Page → Store" chain already reads cleanly with `Store` as
  the store.
- **`@ngrx/data` (`provideEntityData`)** — rejected: it generates REST CRUD
  for server entities; our queries and polygons are local, and the
  generated actions would not match the assignment's effects and reducers.

## Referenced by

- `apps/web/CLAUDE.md` → Structure (`state/`) and Layers
- `docs/specs/search/typeahead-results/plan.md`, `docs/specs/search/query-history/plan.md`,
  `docs/specs/annotations/polygon-editor/plan.md`, `docs/specs/sync/user-data/plan.md`
  (state, effects, registration)
- `docs/specs/search/typeahead-results/spec.md`, `docs/specs/search/query-history/spec.md`,
  `docs/specs/annotations/polygon-editor/spec.md`
