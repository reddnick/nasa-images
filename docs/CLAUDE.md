# Documentation zone

This file governs the agent when working inside `docs/`. Code conventions
live in the root `CLAUDE.md` and the apps' `CLAUDE.md` — not here.

## Where each kind of doc goes

| Need                                            | Location                                 | Template                                   |
| ----------------------------------------------- | ---------------------------------------- | ------------------------------------------ |
| Feature WHAT/WHY (stories, FRs, success)        | `specs/<domain>/<feature>/spec.md`       | [`templates/spec.md`](templates/spec.md)   |
| Feature HOW (API, data, files, edge cases)      | `specs/<domain>/<feature>/plan.md`       | [`templates/plan.md`](templates/plan.md)   |
| Feature checklist (left, done, where it landed) | `specs/<domain>/<feature>/tasks.md`      | [`templates/tasks.md`](templates/tasks.md) |
| Architectural decision ("X over Y")             | `adr/NNNN-<kebab-title>.md`              | [`templates/adr.md`](templates/adr.md)     |

Indexes: [`specs/README.md`](specs/README.md) (every feature, its status) and
[`adr/README.md`](adr/README.md) (every ADR).

## Commands (`.claude/commands/`)

- `/new-spec <domain>/<feature>` — scaffold WHAT/WHY
- `/new-plan <path-to-spec>` — scaffold HOW next to the spec
- `/new-tasks <path-to-plan>` — scaffold the checklist next to the plan
- `/new-adr <kebab-title>` — scaffold an ADR with the next number

Skills that guide the writing: `spec-author`, `plan-author`, `adr-author`;
`docs-hygiene` audits the whole tree.

## Rules for the agent

1. Every file in `specs/` and `adr/` has the frontmatter of its template.
2. **Spec ≠ Plan.** The spec is technology-agnostic: no endpoints, tables,
   file paths, library names, env vars, code. The plan is the technical
   mapping. Don't mix them.
3. **Always a folder.** A feature owns `specs/<domain>/<feature>/` with
   `spec.md` + `plan.md` + `tasks.md` (and optional diagrams, research
   notes). No flat `<feature>.spec.md` files.
4. A feature that touches the API contract or persisted data has a spec
   **and** a plan. A UI-only tweak may have only a spec.
5. **Traceability.** FRs are numbered `FR-001…`; the plan cites them per
   section; every task names its FR or plan section; tests name the FR in
   their `describe`/`it` text (`FR-003: rejects an empty title`).
6. Unknowns are marked `[NEEDS CLARIFICATION: …]` in the spec. A spec with
   open clarifications is not `Approved` — ask the owner, record the answer
   in `HANDOFF.md` → Decisions, then edit the spec.
7. Frontmatter links are mandatory and bidirectional: spec `plan:` ↔ plan
   `spec:`, plan `tasks:` ↔ tasks `spec:` / `plan:`.
8. When a status changes — update `status:` and `updated:` in the
   frontmatter **and** the row in `specs/README.md`.
9. **`[x]` needs evidence** after it — a commit hash for code, test counts
   for tests (`api e2e 14/14`). A box ticked on "it was done" is not done.
10. **Plan drift is fixed in the same commit** that causes it (real route,
    real file names). The plan describes the code that exists.
11. **A shipped feature changed later** — a new dated section in its
    `tasks.md` with the owner's words; the changed FRs marked
    `(changed YYYY-MM-DD)` in the spec.
12. No spec for a bugfix, refactor, dependency bump or cosmetic tweak.
13. An ADR only when the decision rules out a credible alternative, or is
    expensive to reverse. Superseding an ADR updates the old one's status
    with a forward link; never delete an ADR.
14. Links: relative inside `docs/`; from outside, rooted at the repo
    (`docs/specs/...`).

## Status lifecycles

```
SPEC:   Draft → Approved → Implemented → (Deprecated | Superseded)
PLAN:   Draft → Approved → Implemented
TASKS:  Open → In progress → Done        (Done = every box ticked with evidence)
ADR:    Proposed → Accepted → (Superseded by ADR-NNNN | Deprecated)
```

The spec changes when the **product contract** changes; the plan changes
when **code reality** changes. They evolve on independent clocks.
