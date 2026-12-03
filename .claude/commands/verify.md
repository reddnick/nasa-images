---
description: Run every quality gate (lint, typecheck, tests, build) and report only what failed
argument-hint: '[web|api]'
---

Run the quality gates for `$ARGUMENTS` (all workspaces when empty).

1. Pick the filter: `web` → `--filter web`, `api` → `--filter api`, empty →
   every workspace.
2. Run, in this order, stopping at the first red gate:

   ```bash
   pnpm [--filter <app>] lint 2>&1 | tail -30
   pnpm [--filter <app>] typecheck 2>&1 | tail -30
   pnpm [--filter <app>] test 2>&1 | grep -E "FAIL|✗|×|Tests|passed|failed" | tail -40
   pnpm --filter api test:e2e 2>&1 | grep -E "FAIL|✗|×|Tests|passed|failed" | tail -40   # api only
   pnpm [--filter <app>] build 2>&1 | tail -20
   ```

3. Report a table: gate · result · counts (tests passed/total). For a red
   gate show only the failing file, line and message.
4. Do not fix anything in this command unless the user asks — report.
