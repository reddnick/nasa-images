---
name: plan-author
description: Guidance for writing the technical plan (plan.md) that maps a spec's FRs onto Angular and NestJS code — data model, API contract, web routes and state, file structure, edge cases, verification. Use on /new-plan or when creating or editing any plan.md.
---

# plan-author

## Mandate

Map the spec onto concrete code. Every section is grounded in FRs; every FR
is covered by some section.

## Pre-flight

1. `./spec.md` exists, has no `[NEEDS CLARIFICATION`, and its FRs are
   numbered. Otherwise stop.
2. Read the conventions of the apps the feature touches
   (`apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`) and `docs/adr/README.md`.
   The plan applies them; it does not reinvent them.
3. Look at what exists: `grep` for the domain in `apps/*/src` — extend an
   existing module/feature rather than creating a parallel one.

## Sections

1. **Summary** — FRs → code areas, key decisions, ADR links.
2. **Data model** — entities, fields, constraints, and which FR needs each
   field. Storage choice (in-memory repository vs database) — an ADR if it
   is a real choice.
3. **API contract** — per endpoint: method + path derived from the URL
   rules in `apps/api/CLAUDE.md`, auth, request table with validation
   (name the Zod schema), response example in the `{ data }` envelope, an
   error table with status + stable code. Always include `422` for
   validating routes and `404` for `:id` routes.
4. **Web** — routes → pages → store methods, the state union per async
   view, the four UI states.
5. **File structure** — the tree of files that appear or change. This is
   the task breakdown unit.
6. **Configuration** — env vars per app, required or not, defaults.
7. **Edge cases & security** — limits, repeats and races, ownership, what
   is logged and what never reaches a response.
8. **Verification** — unit and e2e tests per FR, the QA command.

## ADR trigger

A choice future readers will ask "why?" about — storage, state library,
auth model, a deviation from the Angular style guide — gets
`/new-adr <title>` and a link in `related-adrs`.

## After the plan

`/new-tasks <path-to-plan>`. Progress lives in `tasks.md`, never in the plan.

## When the code diverges

Fix the plan in the **same commit**, and add a line to `HANDOFF.md` →
Deviations. The plan describes the code that exists.
