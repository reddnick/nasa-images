---
id: ADR-0004
title: PrimeNG and Tailwind Over Angular Material
status: Superseded by ADR-0005
date: 2026-12-03
deciders: ['@reddnick']
---

# ADR-0004: PrimeNG and Tailwind Over Angular Material

> **Superseded by [ADR-0005](0005-angular-material-over-primeng-after-licence-change.md)
> on 2026-12-03.** PrimeNG 22 turned out to require a PrimeUI licence key
> (the MIT era ended with 21.1.10); the reference must stay MIT.

## Context

The owner's assignment asks for a professionally styled UI and leaves the
toolkit open. The three tier 1 plans were first written against Angular Material:
it is official, its accessibility is exemplary, and `mat-autocomplete`,
`MatDialog` and the CDK virtual scroll cover the search field, the viewer
and the list. The owner reviewed the Angular component libraries on
2026-12-03, prefers PrimeNG visually, and wants Tailwind for layout and
spacing. PrimeNG dropped its own utility CSS (PrimeFlex) in favour of
Tailwind and ships a Tailwind plugin that exposes the theme's colours as
utilities, so the two are designed to be used together. Versions were
verified the same day: PrimeNG 22.1.6 requires `@angular/core ^22.1` and
`@angular/cdk ^22.1`, which matches Angular 22.3; Tailwind 4.3.5 integrates
with the Angular CLI through `@tailwindcss/postcss`.

## Decision

The UI toolkit is PrimeNG (styled mode, Aura preset, dark mode following
the system) with Tailwind 4 for layout and spacing, bridged by
`tailwindcss-primeui`; Angular CDK stays for virtual scroll, focus and
live-announcer helpers.

Components are imported one by one (`import { AutoComplete } from
'primeng/autocomplete'`), so only what is used ships. `providePrimeNG({
theme: { preset: Aura, options: { darkModeSelector: 'system' } }, ripple:
false })` in `app.config.ts`; `styles.css` holds `@import "tailwindcss"`,
`@plugin "tailwindcss-primeui"` and the project's `@theme` tokens (row
height, thumbnail size, z-indices). Templates use Tailwind utilities and
PrimeNG's semantic colour utilities (`bg-surface-0`, `text-primary`,
`dark:`); a component keeps an SCSS file only for what utilities cannot
express (canvas sizing, grid areas, `contain`). Dialogs are PrimeNG
DynamicDialog and ConfirmDialog; the search field is `pInputText` with
`p-autocomplete` for suggestions. The unstyled mode is not used: it would
double the styling work for no gain on a reference implementation.

## Consequences

- ✅ The owner's preferred look, with a coherent theme (Aura) and a dark
  mode that costs one option.
- ✅ Tailwind utilities keep spacing and layout in the template, next to
  the markup, with `prettier-plugin-tailwindcss` ordering classes.
- ✅ One colour source: PrimeNG theme tokens drive both the components and
  the Tailwind utilities through the plugin, so no hex values in code.
- ✅ PrimeNG components are standalone and tree-shakable; the per-component
  import keeps the bundle to what is used.
- ⚠️ PrimeNG components are heavier than their Material twins, and the
  styled mode ships the whole Aura preset (design tokens for every
  component, 114 kB raw measured on 2026-12-03) plus a 17 kB licence
  manager. The initial bundle budget in `angular.json` is the guard — set
  to warn 600 kB / error 700 kB raw after that measurement (the first plan
  said 400/500; `HANDOFF.md` → Deviations) — and the transfer size
  (112 kB gzip before any feature code) is the number the README reports.
  Trimming the preset to the components in use is a measured optimisation
  of the performance task, not a default.
- ⚠️ `p-autocomplete` owns the keyboard on the field; the typeahead's
  "Arrow Down into the results" must go through its API (panel closed or
  no suggestions), not a custom handler.
- ⚠️ Focus restoration after DynamicDialog closes is verified at
  implementation; if PrimeNG does not restore it, the opening effect
  records the opener and `onClose` focuses it (FR-004 of the viewer spec).
- 💸 Two styling systems to know (PrimeNG design tokens and Tailwind); the
  `apps/web/CLAUDE.md` → Styles section is rewritten to say which does
  what.
- 💸 PrimeNG majors track Angular majors with a lag of weeks; an Angular
  upgrade waits for PrimeNG, as it already waits for NgRx (ADR-0002).
- 💸 Material's accessibility is the reference bar; every PrimeNG component
  used is checked with an automated audit in e2e (SC-007 of each spec).

## Alternatives considered

- **Angular Material + CDK** — rejected by the owner on looks; it remains
  the fallback if PrimeNG blocks a requirement, and CDK stays either way.
- **PrimeNG unstyled mode + Tailwind** — rejected: full control over the
  look at the price of styling every component by hand; the styled Aura
  preset already looks professional.
- **spartan/ui (headless + Tailwind)** — rejected: shadcn-style copied
  components give control but less out-of-the-box behaviour (dialog,
  autocomplete) and a smaller community for a reference others will read.
- **NG-ZORRO, Taiga UI** — rejected: comparable scope, but the owner did not
  prefer their look, and neither ships a first-party Tailwind bridge.

## Referenced by

- `docs/specs/search/typeahead-results/plan.md` → Styling, Components
- `docs/specs/search/query-history/plan.md` → Components
- `docs/specs/annotations/polygon-editor/plan.md` → Effects, Components
- `apps/web/CLAUDE.md` → Styles
