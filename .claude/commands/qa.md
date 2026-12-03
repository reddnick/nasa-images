---
description: Black-box QA of one feature — runs the qa-tester agent against its spec and the running app
argument-hint: <docs/specs/<domain>/<feature>/spec.md> [--retest <report.md>]
---

Run an independent QA pass. Arguments: `$ARGUMENTS`

The qa-tester agent is worth something only because it knows nothing but
the spec. This session probably wrote the code, so its job here is purely
mechanical: bring the app up, hand over the fixed prompt, file the report.
Do not editorialise at any step.

## 1. Check the arguments

- The first argument must be an existing `docs/specs/<domain>/<feature>/spec.md`.
  Anything else — stop and ask for the spec path.
- `--retest <report.md>` — a previous report to re-check.

## 2. Bring the app up

1. Warn the user if the working tree has uncommitted changes — QA tests
   what is running, and the report should name a commit.
2. Start what the feature needs in the background, from the committed code:
   `pnpm dev:api` and/or `pnpm dev:web`. Wait until each answers
   (`curl -sf http://localhost:3000/api/v1/health`, `curl -sf http://localhost:4200`).
3. Write `.qa/env.md` (create `.qa/`; it is git-ignored) with: the commit
   (`git rev-parse --short HEAD`), the URLs (web, API, Swagger
   `http://localhost:3000/docs`, OpenAPI JSON `http://localhost:3000/docs-json`),
   any test credentials, and caveats (no email sending, in-memory storage
   resets on restart, etc.). Nothing about the implementation.
4. If something does not start — stop and show the failing step and the
   tail of its log. Do not change code to get it up.

## 3. Launch the agent

Agent tool, `subagent_type: qa-tester`, **exactly** this prompt:

```
Feature spec: <spec path>
Environment: .qa/env.md
[Re-test: <path of the previous report>]

Test this feature against its spec, following your instructions.
```

Add nothing else: no summary of the change, no hints on focus, no results of
your own testing. If the user asked for a focus, pass it as their quoted
words.

## 4. File the report

- Save the report verbatim to `.qa/reports/<YYYY-MM-DD-HHmm>-<domain>-<feature>.md`.
- Show the user: the result line, each `BUG` / `CONTRACT-DRIFT` title with
  severity, and the report path.
- Do not fix anything in this turn and do not argue with findings in the
  report. A disagreement goes separately, marked as the developer's view.
- Next step: every confirmed `BUG` becomes a failing test first, then the
  fix; then `/qa <spec> --retest <report path>`.
- Stop the dev servers you started.
