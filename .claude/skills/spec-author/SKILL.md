---
name: spec-author
description: Section-by-section guidance for writing a feature spec (docs/specs/<domain>/<feature>/spec.md) — user stories with Given/When/Then, numbered FRs, measurable success criteria, technology-agnostic. Use on /new-spec or when creating or editing any spec.md.
---

# spec-author

## Mandate

Drive the spec from blank to a defensible Draft, one section at a time.
Enforce the Spec Kit invariant: **technology-agnostic** — the spec says
WHAT and WHY; `plan.md` says HOW.

## Workflow

1. **Grounding.** Find the owner's request for this feature in
   `handoff/decisions.md` (dated, in English). A feature the owner did not
   request is scope creep — ask the owner before writing it, and record the
   answer there.
2. **User stories first.** P1 before anything else. Each story is
   independently testable and shippable alone. Given/When/Then: at least 2
   scenarios for P1, at least 1 for P2/P3.
3. **Functional Requirements** — `FR-001…`, one capability each, with
   MUST/SHOULD. Capabilities, not implementations: "uses a debounced
   RxJS stream" → "the list MUST update as the user types without a
   submit button".
4. **Mark unknowns** — `[NEEDS CLARIFICATION: …]`. Never guess a limit, a
   rule or a behaviour the owner has not stated; collect them and ask the
   owner in one message. Answers go to `HANDOFF.md` → Decisions.
5. **Key Entities** in domain language, with their important attributes
   and relationships — no types, no tables.
6. **Success Criteria** — measurable (time, count, percentage). Refuse
   "users will be happy".
7. **Edge cases, Assumptions, Out of Scope** — always filled. An empty Out
   of Scope is a smell: say explicitly what the test assignment does not
   ask for (auth, i18n, offline…), so the reviewer sees it was a choice.
8. **Frontmatter + index.** `status: Draft`, dates, `plan: ./plan.md`; the
   row in `docs/specs/README.md`.

## Banned in spec.md

HTTP methods or paths · table/column names · file paths · library or
framework names · env variable names · code. Redirect them to the plan.

## Allowed

Personas and journeys · capabilities · domain entities · measurable
outcomes · constraints expressed as outcomes ("the list shows the first
results in under a second on a typical connection").

## Quality bar for each FR

- Testable: you can write the `it('FR-00N: …')` line for it right now.
- Unambiguous: two developers would build the same behaviour.
- Bounded: limits are numbers, not "reasonable".

When done, offer `/new-plan docs/specs/<domain>/<feature>/spec.md`.
