---
name: docs-hygiene
description: Audits docs/ for rot — broken spec/plan/tasks links, status drift, ticks without evidence, FRs without tests, plans that no longer match the code, stale indexes. Use when asked to audit or check the docs, and before submitting the assignment.
---

# docs-hygiene

`docs/` rots silently. This skill surfaces the rot; it does not auto-fix.

## Checks

1. **Links.** Every `spec.md` → `plan:` exists; every `plan.md` → `spec:`
   and `tasks:` exist; every `tasks.md` → `spec:` and `plan:` exist and
   point back. Report **broken link**.
2. **Status drift.**
   - `tasks.md` `Done` with an open box, or all boxes ticked while not `Done`.
   - Spec `Implemented` while its tasks are not `Done`.
   - Frontmatter status ≠ the row in `docs/specs/README.md`.
3. **Unproven ticks.** A `[x]` without a commit hash or test counts after
   it. For each hash: `git cat-file -e <hash>` — missing → **claimed but
   missing**.
4. **FR coverage.** For each FR in an `Approved`/`Implemented` spec:
   - some task names it, and
   - some test names it (`grep -rn "FR-00N" apps/*/src apps/*/test`).
     Report **FR without task** / **FR without test**.
5. **Plan vs code.** Paths in the plan's «File structure» and routes in
   «API contract» exist in the code (`grep` the controller decorators).
   Mostly missing → **plan drift**.
6. **Open clarifications.** `[NEEDS CLARIFICATION` in a spec that is not
   `Draft`.
7. **ADR index.** Every `docs/adr/[0-9]*.md` is in `docs/adr/README.md`
   with the same status; "Referenced by" matches the specs that link it.
8. **Journal.** `HANDOFF.md` "Last updated" is older than the newest commit
   touching `docs/` → **stale journal**.

## Output

A report grouped by check: file path + one-line action each. Say "clean"
for a check with no findings. After the owner fixes things, run again.
