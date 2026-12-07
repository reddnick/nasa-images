---
id: ADR-0015
title: Search row slot filled by the route
status: Accepted
date: 2026-12-06
deciders: ['@reddnick']
---

# ADR-0015: Search Row Slot Filled by the Route

## Context

`annotations/annotated-images` puts an "Images with polygons" control and
its panel on the search page's field row, beside "Clear history" (its
FR-001). The control lists and opens annotated images, so it needs the
annotations store, its effects and the viewer — all of the annotations
domain. The search page belongs to `search`, which by the lint zones of
`apps/web/eslint.config.mjs` imports no other domain, while `annotations`
already imports `search/index.ts` (results, actions). The control is also
drawn on the prebuilt search page (ADR-0013), so whatever places it must
render the same on the server and in the browser.

## Decision

The search page offers one slot on its field row, named by an injection
token in `core/`, and the app's routes fill it with the annotations
component. `core/ui/search-row-extra.token.ts` declares
`SEARCH_ROW_EXTRA: InjectionToken<Type<unknown> | null>` (default `null`,
nothing rendered); `app.routes.ts` — which already composes the domains'
providers for the search route — provides it with
`AnnotatedImagesControlComponent` from `annotations/index.ts`; the search
page renders it after the "Clear history" slot with a small directive of
its own (`ViewContainerRef.createComponent`; `NgComponentOutlet` was the
first choice, but it pulled its module of `@angular/common` into the
initial bundle, +5 kB raw — measured 2026-12-07).
The component is self-contained (it reads its own store and opens the
viewer itself), takes no inputs from the page and renders as one static
button until its deferred panel is used.

## Consequences

- ✅ The domain rule stays as it is: `search` imports no other domain,
  and the dependency still points one way (annotations → search).
- ✅ The search page does not know what fills the slot; tests of the page
  provide `null` or a stub, and the annotations component is tested on
  its own.
- ✅ Route providers apply to the server render too, so the prebuilt page
  draws the same button the browser hydrates (FR-024).
- ⚠️ The slot is untyped (`Type<unknown>`): no inputs or outputs cross it,
  so anything the control needs from the page (none today — the
  suggestions close by focus) would need another contract.
- ⚠️ The control's code is imported by `app.routes.ts`, so it reaches the
  chunk of the search route; it must stay a small button, with the panel
  behind `@defer`, or it weighs on the first page (prerender SC-001,
  SC-002).
- 💸 A reader of `search.page.html` sees an outlet, not the control; the
  token's comment and this ADR are where the link is made. A second
  extra on the row would turn the single token into a list, with an
  order to define.

## Alternatives considered

- **`search` imports `annotations/index.ts`** — rejected because two
  domains would depend on each other and the lint zone that keeps
  `search` free of other domains would be relaxed for one button.
- **Move the field's row out of the search page into a container the
  shell composes** — rejected because the row holds the search field,
  which carries the search page's typed-text, focus and takeover rules
  (prerender FR-010, FR-011); splitting it across the shell would spread
  those rules over two places.
- **Put the control in the app shell's header** — rejected because the
  owner placed it next to "Clear history", on the field's row.

## Referenced by

- [`docs/specs/annotations/annotated-images/plan.md`](../specs/annotations/annotated-images/plan.md)
  «Decisions» D4, «Web», «File structure»
- [`docs/specs/annotations/annotated-images/tasks.md`](../specs/annotations/annotated-images/tasks.md)
  T905, T930
