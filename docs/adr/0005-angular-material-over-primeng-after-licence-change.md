---
id: ADR-0005
title: Angular Material Over PrimeNG After The PrimeUI Licence Change
status: Accepted
date: 2026-12-03
deciders: ['@reddnick']
---

# ADR-0005: Angular Material Over PrimeNG After The PrimeUI Licence Change

## Context

ADR-0004 chose PrimeNG 22 with Tailwind on the belief that PrimeNG is
MIT-licensed, which was true up to 21.1.10. The first run of the
implemented search page showed a fixed "Invalid PrimeUI License" banner.
PrimeNG 22.0.0 — the first release that supports Angular 22 — moved to
the PrimeUI License: a key is required, the free Community tier is
limited by revenue, head-count and funding, must be re-confirmed every
year, and the banner is rendered unconditionally in production builds when
the key is missing (`primeng-license.mjs`). This project is a reference
that candidates will clone: a dependency that greets them with a licence
banner, or that needs each of them to register for a key, defeats that
purpose. At this point PrimeNG is used by four components and the theme.

## Decision

The UI toolkit is Angular Material 22 (MIT) with Tailwind 4 for layout and
spacing; the Material 3 theme is tuned to resemble PrimeNG's Aura preset,
which the owner liked, and Tailwind colour utilities are mapped onto the
Material system variables.

Concretely: palettes generated from Aura's seeds (emerald primary,
slate neutrals) with the `@angular/material:theme-color` schematic;
`mat.theme()` with `theme-type: color-scheme`, so colours follow the OS
through `light-dark()` (FR-026); Inter-or-system typography, density 0;
component overrides for Aura's 6 px radii and thin outlines
(`mat.button-overrides`, `mat.form-field-overrides`). `styles.css` declares
`@theme inline` tokens such as `--color-surface: var(--mat-sys-surface)` so
templates keep using semantic utilities (`bg-surface`, `text-on-surface`,
`text-on-surface-variant`, `border-outline-variant`,
`bg-secondary-container`). Icons are inline SVG — no icon font, no
network. CDK stays for virtual scroll, focus and announcements. PrimeNG,
`@primeuix/themes`, `primeicons` and `tailwindcss-primeui` are removed.

## Consequences

- ✅ MIT throughout; candidates clone and run with no key and no banner.
- ✅ Official Angular component library: accessibility is the reference
  bar, `mat-autocomplete` and `MatDialog` cover the next two features
  (query history, polygon editor) as the first plans intended.
- ✅ No per-component token trimming (ADR-0004's gotcha disappears);
  Material's theme is generated once from seeds.
- ⚠️ Four components and the global theme are rewritten now; the next
  two plans change their component tables back to Material.
- ⚠️ "Resembles Aura" is an approximation: emerald primary, slate
  surfaces, 6 px radii, compact density. Material's shapes and states will
  still read as Material.
- 💸 Theme overrides are M3 token names that can change between Material
  majors; they live in one file, `src/styles.scss`.
- 💸 Bundle budgets and the README numbers are re-measured after the
  switch.

## Alternatives considered

- **Keep PrimeNG 22 with a Community key** — rejected: the key ships in
  the bundle and the repository, every candidate needs their own or sees
  the banner, eligibility must be re-confirmed yearly, and a commercial
  gate in a reference implementation sends the wrong signal.
- **spartan/ui (headless + Tailwind, MIT)** — rejected: closest to the
  Tailwind look, but headless means more accessibility work by hand, and
  the owner wants a component library.
- **Angular 21 + PrimeNG 21.1.10 (MIT)** — rejected: an older Angular for
  a reference meant to show the current one.

## Referenced by

- Supersedes [ADR-0004](0004-primeng-tailwind-over-angular-material.md)
- `docs/specs/search/typeahead-results/spec.md` and `plan.md` → As built
- `docs/specs/search/query-history/plan.md`,
  `docs/specs/annotations/polygon-editor/plan.md` → Components
- `apps/web/CLAUDE.md` → Styles
