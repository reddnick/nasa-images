---
spec: ./spec.md
plan: ./plan.md
status: Open
owner: '@username'
created: YYYY-MM-DD
updated: YYYY-MM-DD
branch: null
---

# Tasks: <Feature Name>

> **Purpose:** the checklist — what is left, what is done, where it landed.
> Not the WHAT (spec) and not the HOW (plan): a task names an FR or a plan
> section and the files it touches, nothing more.
>
> **Ticking:** `[x]` only with evidence after it — a commit hash for code,
> test counts for tests. Example:
> `- [x] T001 Recipe schemas — FR-001 · apps/api/src/modules/recipe/recipe.schemas.ts — a1b2c3d`

One paragraph: where the work came from (the spec's FRs and the owner's
decision, dated) and what it changes for the user.

## API

- [ ] T001 Zod schemas + inbound DTOs — FR-00N · `apps/api/src/modules/<domain>/`
- [ ] T002 Repository + entity — plan «Data model»
- [ ] T003 Service rules + unit tests — FR-00N
- [ ] T004 Controller + views + Swagger — plan «API contract»
- [ ] T005 e2e: happy path, 422, 404 — FR-00N · `apps/api/test/<domain>.e2e-spec.ts`

## Web

- [ ] T010 Models, mapper, `<domain>.api.ts` — plan «API contract»
- [ ] T011 Store with state union + tests — FR-00N
- [ ] T012 Page: loading / error / empty / data — FR-00N
- [ ] T013 Presentational components — FR-00N
- [ ] T014 Route wired, lazy-loaded — plan «Web»

## Docs

- [ ] T020 Spec and plan match the code (routes, names, FRs)
- [ ] T021 `HANDOFF.md`: decisions, deviations, known issues

## Verification

- [ ] T030 Targeted tests of the touched files — <pattern> (N/N)
- [ ] T031 `pnpm verify` once at the end — web N/N, api unit N/N, api e2e N/N
- [ ] T032 `/review` — findings fixed or answered
- [ ] T033 `/qa <spec>` — report path, BUGs fixed and re-tested

## Open

Questions that block a task, each with who answers it. A decision, once
made, goes to `HANDOFF.md` → Decisions and to the task it unblocks.
