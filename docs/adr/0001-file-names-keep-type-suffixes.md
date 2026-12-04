---
id: ADR-0001
title: File names keep their type suffix
status: Accepted
date: 2026-12-03
deciders: ['@reddnick']
---

# ADR-0001: File names keep their type suffix

## Context

Since v20 the Angular style guide and CLI drop type suffixes:
`ng g component recipe-card` produces `recipe-card.ts` with class
`RecipeCard`, and `ng g service recipe` produces `recipe.ts` with class
`Recipe` — the same name a domain model would want. NestJS keeps suffixes
(`recipe.service.ts`). This repository holds both apps, and a reviewer —
human or agent — finds files by glob and by name.

## Decision

Every file name carries its type: `recipe-card.component.ts`,
`recipe-list.page.ts`, `recipe.store.ts`, `recipe.api.ts`,
`recipe.service.ts`. The Angular CLI is configured to generate them
(`angular.json` → `schematics`: `type: "component"`, `type: "service"`,
`type: "directive"`, `typeSeparator: "."`), so the rule costs nothing at
generation time.

## Consequences

- ✅ One convention across web and api; `**/*.store.ts` finds every store.
- ✅ Class names never collide with domain models (`Recipe` vs `RecipeApi`).
- ⚠️ Deviates from the current Angular style guide — new Angular code
  samples need their names adjusted.
- 💸 The `angular.json` schematics block must survive CLI upgrades.

## Alternatives considered

- **Angular's default (no suffixes)** — rejected: services and models
  collide by name, and web and api would follow two conventions.
- **Suffixes only for services** — rejected: half a rule is harder to
  remember than a whole one.

## Referenced by

- Root `CLAUDE.md` → Naming; `apps/web/CLAUDE.md` → Naming
- `docs/specs/search/typeahead-results/plan.md`, `docs/specs/search/query-history/plan.md`,
  `docs/specs/annotations/polygon-editor/plan.md` (`related-adrs`)
