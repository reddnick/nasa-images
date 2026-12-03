---
description: Review the branch diff with the reviewer agents in parallel and merge their findings
argument-hint: '[base-branch]'
---

Review the changes of the current branch against `$ARGUMENTS` (default: the
repository's default branch, found with
`git symbolic-ref refs/remotes/origin/HEAD` or `main`).

1. `git diff --stat <base>...HEAD` — if empty, say so and stop.
2. Launch in **one message**, in parallel, each with a short prompt naming
   the base branch and the changed files:
   - `typescript-reviewer` — always
   - `silent-failure-hunter` — when the diff has `catch`, HTTP calls,
     promises/observables, or error mapping
   - `security-reviewer` — when the diff touches auth, user input, uploads,
     env/secrets, or CORS
3. Merge the reports: drop duplicates, rank CRITICAL → HIGH → MEDIUM, and
   for each finding give `file:line`, the problem, and the fix in one line.
4. Check the diff against the spec too: for each FR the tasks claim done,
   is there a test that names it? List FRs without one.
5. Do not edit code in this command. Ask which findings to fix.
