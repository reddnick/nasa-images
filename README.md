# Angular + NestJS starter for Claude Code

A starter kit for a project built with Claude Code: Spec-Driven Development
(request → spec → plan → tasks → code → review → black-box QA), project rules
in layered `CLAUDE.md` files, slash commands, skills, review agents, hooks,
and a strict ESLint / Prettier / commit setup for Angular and NestJS.

Verified on 2026-12-03 with Node 24, pnpm 11, Angular 22, NestJS 12,
ESLint 10: `scripts/bootstrap.sh` → `pnpm verify` green, the example code in
the skills compiles, lints and passes its tests.

## Start

```bash
cp -R claude-starter-angular-nest my-assignment && cd my-assignment
nvm use                                   # Node from .nvmrc (Angular 22 needs >= 22.22)
bash scripts/bootstrap.sh --name my-assignment          # web + api
bash scripts/bootstrap.sh --name my-assignment --no-api # Angular only
```

The script scaffolds `apps/web` (Angular CLI) and `apps/api` (Nest CLI),
puts the kit's `CLAUDE.md` and `eslint.config.mjs` on top, and aligns the
scaffold with the conventions:

- Angular: root component renamed to `AppComponent` / `app.component.*`, CLI
  schematics set to generate type suffixes (ADR-0001), `dev` / `lint` /
  `typecheck` scripts, `noUncheckedIndexedAccess`.
- Nest: one linter (oxlint → ESLint), the `@nestjs/observe` hosted
  telemetry the Nest CLI wires in by default is removed, `@nestjs/config`
  wired in `AppModule`, `zod` + `@nestjs/swagger` installed.
- Workspace: root Prettier / editorconfig only, `allowBuilds` for pnpm,
  `packageManager` pinned, git hooks (Prettier on staged files,
  commitlint).

Then:

1. Fill the header of `CLAUDE.md` and record the owner's first request in `HANDOFF.md`.
2. `claude` in the repo → `/new-spec <domain>/<feature>` → `/new-plan` →
   `/new-tasks` → `/implement` → `/verify` → `/review` → `/qa`.
3. Commit: `git add -A && git commit -m "chore: bootstrap from starter kit"`.

## What is inside

```
CLAUDE.md                     # global rules: layout, SDD flow, naming, TS, DoD, git, context hygiene
apps/web/CLAUDE.md            # Angular: layers (Route → Page → Store → Api), naming, signals, 4 UI states
apps/api/CLAUDE.md            # Nest: Controller → Service → Repository → Entity, envelope, error codes, URLs
docs/CLAUDE.md                # SDD rules: spec ≠ plan, FR traceability, statuses, evidence for [x]
docs/templates/               # spec.md (Spec Kit shape), plan.md, tasks.md, adr.md
docs/adr/0001-…               # why file names keep type suffixes
HANDOFF.md                    # work journal: decisions, deviations, known issues, traps
.claude/
  settings.json               # permissions allowlist, .env read deny, hooks
  hooks/big-file-guard.mjs    # refuses whole reads of files > 64 KB (context cost)
  hooks/format-on-edit.mjs    # Prettier on every file Claude writes
  hooks/qa-guard.mjs          # keeps the QA agent away from code (black-box)
  commands/                   # /new-spec /new-plan /new-tasks /new-adr /implement /verify /review /qa
  skills/                     # spec-author plan-author adr-author docs-hygiene
                              # angular-feature nest-module testing-strategy
  agents/                     # typescript-reviewer silent-failure-hunter security-reviewer tdd-guide qa-tester
eslint.config.mjs             # root (tooling); apps have their own flat configs
apps/web/eslint.config.mjs    # angular-eslint: OnPush default, signals, inject(), control flow, a11y
apps/api/eslint.config.mjs    # type-checked: no-floating-promises, no-console, process.env only in config/
.prettierrc .editorconfig .nvmrc .gitattributes .gitignore commitlint.config.mjs
.github/workflows/ci.yml      # pnpm verify on every PR
.github/pull_request_template.md
scripts/bootstrap.sh
```

## Ideas carried over, and why

- **Spec ≠ Plan ≠ Tasks.** WHAT/WHY in a technology-agnostic spec with
  numbered FRs and Given/When/Then; HOW in the plan, citing FRs; progress
  in `tasks.md`, ticked only with evidence (commit hash, test counts).
- **Layered `CLAUDE.md`.** Root = what applies everywhere; each zone has
  its own file; skills hold the recipes. Nothing is copied down — linked.
- **Thin edges, rules in one place.** Route → Page → Store → Api in web,
  Controller → Service → Repository → Entity in api; Views as the only
  outbound shape; stable error codes.
- **Black-box QA.** `/qa` hands the qa-tester agent only the spec and a
  running app; a hook stops it from reading code, so it tests what the
  spec says, not what the code does.
- **Context hygiene.** Big files by section, output cut to the failures,
  targeted tests while working and one full run at the end.
- **A journal.** Decisions in the owner's words with dates, deviations from
  the plan, known issues — so a reviewer sees what was chosen and why.

Delete this README's "Start" section once the project is bootstrapped and
replace it with how to run the assignment.
