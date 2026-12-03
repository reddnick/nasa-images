---
description: Scaffold a technical plan next to an existing spec
argument-hint: <path-to-spec>
---

Create the technical plan for the spec at `$ARGUMENTS`.

Steps:

1. Validate that `$ARGUMENTS` is an existing
   `docs/specs/<domain>/<feature>/spec.md`. Refuse otherwise.
2. If the spec still has `[NEEDS CLARIFICATION` markers, list them and stop:
   the plan of an unclear spec bakes guesses into code. Ask the owner.
3. If `plan.md` already exists beside it, refuse and tell the user to edit it.
4. Read the spec: frontmatter, Functional Requirements, Key Entities, Edge
   Cases.
5. Read the conventions the plan must follow: `apps/api/CLAUDE.md` and/or
   `apps/web/CLAUDE.md` (only the apps the feature touches), and
   `docs/adr/README.md`.
6. Copy `docs/templates/plan.md` beside the spec. Frontmatter:
   `spec: ./spec.md`, `tasks: ./tasks.md`, `status: Draft`, `owner` as the
   spec, `created` / `updated` today.
7. Follow the `plan-author` skill. Every section cites the FRs it covers;
   every FR is covered by some section — list any that are not.
8. If the plan makes a non-routine choice (storage, auth model, state
   library…), suggest `/new-adr <title>` and link it in `related-adrs`.
9. Set the spec's status to `Approved` if the owner agreed to it, update the
   `docs/specs/README.md` row, then suggest `/new-tasks <path-to-plan>`.
