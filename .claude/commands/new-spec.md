---
description: Scaffold a new feature folder with spec.md inside
argument-hint: <domain>/<feature>
---

Create a new feature folder at `docs/specs/$ARGUMENTS/` containing `spec.md`.

Steps:

1. Validate the argument: exactly `<domain>/<feature>`, both kebab-case
   (`a-z0-9-`). Refuse otherwise.
2. If `docs/specs/$ARGUMENTS/` already exists, refuse and tell the user to
   edit the `spec.md` inside it.
3. Find the owner's request this feature comes from in
   `handoff/decisions.md`. If there is none, ask the owner for it and record
   the answer there, dated, before writing the spec.
4. Copy `docs/templates/spec.md` to `docs/specs/$ARGUMENTS/spec.md` and fill
   the frontmatter: `title` (title case of the feature), `domain`,
   `status: Draft`, `owner` (`git config user.name`), `created` and
   `updated` (today), `plan: ./plan.md`.
5. Add a row to `docs/specs/README.md`: domain, link to `spec.md`, `Draft`,
   plan/tasks `—`, today's date.
6. Follow the `spec-author` skill to write the spec section by section —
   technology-agnostic, every unknown marked `[NEEDS CLARIFICATION: …]`.
7. When the spec has no open clarifications, suggest
   `/new-plan docs/specs/$ARGUMENTS/spec.md`.
