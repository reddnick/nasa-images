---
description: Scaffold the task checklist next to an existing spec and plan
argument-hint: <path-to-plan>
---

Create the task checklist for the plan at `$ARGUMENTS`.

Steps:

1. Validate that `$ARGUMENTS` is an existing
   `docs/specs/<domain>/<feature>/plan.md` with a `spec.md` beside it.
   Refuse otherwise.
2. If `tasks.md` already exists beside it, refuse and tell the user to edit
   it directly.
3. Copy `docs/templates/tasks.md` beside the plan. Frontmatter:
   `spec: ./spec.md`, `plan: ./plan.md`, `status: Open`, `owner` as the
   plan, `created` / `updated` today, `branch: null`.
4. Fill the tasks from the plan, section by section: one task per piece of
   work small enough for one commit, each naming its FR-NNN or plan section
   and the files it touches. Order them so tests come with (or before) the
   code they cover. Drop template sections that do not apply (no API → no
   «API»). Keep «Docs» and «Verification» always.
5. Check coverage: every FR of the spec appears in at least one task. List
   any that do not and ask whether they are out of scope.
6. In the plan's frontmatter make sure `tasks: ./tasks.md`. Update the
   `docs/specs/README.md` row (Tasks: `Open`).
7. Suggest `/implement docs/specs/<domain>/<feature>/tasks.md`.
