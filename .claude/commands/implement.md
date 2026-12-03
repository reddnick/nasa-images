---
description: Implement a feature from its tasks.md — test first, tick each task with evidence
argument-hint: <path-to-tasks.md> [T001,T002…]
---

Implement the tasks in `$ARGUMENTS`.

## Before the first line of code

1. Validate the path is `docs/specs/<domain>/<feature>/tasks.md`. Read it
   whole, then the `plan.md` **sections the tasks name** (not the whole plan
   if it is long — `grep -n "^## "` first) and the spec's FRs they cite.
2. Read the `CLAUDE.md` of every app the tasks touch, and the matching skill
   (`angular-feature`, `nest-module`, `testing-strategy`). For anything the
   framework may have changed since your training data, check the installed
   version's docs (`apps/api/AGENTS.md`, `node_modules/<pkg>/**/*.d.ts`)
   before writing code from memory.
3. If the current branch is the default branch, create
   `feat/<domain>-<feature>` and write it to the tasks' `branch:`.
   Set `status: In progress`.
4. If a task contradicts the plan or the plan contradicts the spec — stop
   and ask. Do not resolve it silently.

## For each task (in order, or only the IDs given)

1. **Test first** — write the test that names the FR
   (`it('FR-003: rejects an empty title', …)`) and watch it fail for the
   right reason.
2. **Minimal code** to make it pass, following the app's conventions.
3. Run **only the touched tests** (`pnpm --filter <app> test -- <pattern>`),
   output cut to the tail.
4. Lint + typecheck the touched app.
5. Commit: Conventional Commit, English, scope = domain.
6. Tick the box with evidence: `— <short hash>` (and test counts for test
   tasks). Update `updated:` in the frontmatter.
7. If the code had to differ from the plan, fix the plan in the same commit
   and add a line to `HANDOFF.md` → Deviations.

## At the end

1. `pnpm verify` **once**, output cut to the failures and the summary.
2. Run `/review` on the branch diff; fix or answer every finding.
3. Update `docs/specs/README.md`, `HANDOFF.md` (Now, Done, Known issues).
4. Report: tasks done (with hashes), test counts, what is left open, and
   suggest `/qa docs/specs/<domain>/<feature>/spec.md`.

Never tick a box you have not verified. Never mark the feature done while
`pnpm verify` is red.
