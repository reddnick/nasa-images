# <Project Name>

<One paragraph: what this project is — the test assignment in one sentence,
who uses the result, and what "done" means for the reviewer.>

The specs in [`docs/specs/`](docs/specs/README.md) are the source of truth
for what the product must do. Only the owner's decisions, recorded dated in
[`handoff/decisions.md`](handoff/decisions.md), change them: a decision first,
then the spec edit that follows it.

## Repository layout

```
.
├── apps/
│   ├── web/          # Angular app — conventions: apps/web/CLAUDE.md
│   └── api/          # NestJS API (optional) — conventions: apps/api/CLAUDE.md
├── docs/             # Specs, plans, tasks, ADRs — rules: docs/CLAUDE.md
│   ├── specs/<domain>/<feature>/{spec,plan,tasks}.md
│   ├── adr/NNNN-*.md
│   └── templates/
├── packages/
│   └── contracts/    # @nasa-search/contracts — zod/mini schemas shared by web and api (ADR-0009)
├── scripts/          # bootstrap.sh and other one-off tooling
├── HANDOFF.md        # work journal: now, known issues, environment traps
├── handoff/          # the journal's long lists: decisions.md, deviations.md, done.md
└── .claude/          # commands, skills, agents, hooks, settings
```

Every nested `CLAUDE.md` holds the rules of its zone. This file holds what
applies everywhere — do not copy its content down, link to it.

## Tech stack

| Part       | Stack                                                                 |
| ---------- | --------------------------------------------------------------------- |
| `apps/web` | Angular 22+ (standalone, signals, zoneless, OnPush), SCSS, Vitest     |
| `apps/api` | NestJS 12+ (ESM), Zod via Standard Schema, Swagger on `/docs`, Vitest |
| Tooling    | pnpm workspaces, TypeScript strict, ESLint flat config, Prettier      |

Node version: `.nvmrc`. Package manager: **pnpm only** — never npm or yarn.

## Commands

```bash
pnpm install              # all workspaces
pnpm dev:web              # Angular dev server (http://localhost:4200)
pnpm dev:api              # Nest in watch mode (http://localhost:3000, Swagger on /docs)
pnpm lint                 # ESLint, every workspace, + no Cyrillic in tracked files
pnpm typecheck            # tsc --noEmit, every workspace
pnpm test                 # unit tests, every workspace, + scripts/*.spec.mjs
pnpm build                # production builds
pnpm format               # Prettier write
pnpm verify               # format check + lint + typecheck + unit + e2e + build — the gate before "done"
```

## How work flows (Spec-Driven Development)

Every feature goes through these steps, each step's file committed on the
feature's branch. Do them without being asked when the owner describes a
feature:

1. **Decision** — the owner's words, dated, into `handoff/decisions.md`,
   translated into English when the owner wrote in another language. A real
   choice between options goes to the owner as a question first.
2. **Spec** — `/new-spec <domain>/<feature>`: WHAT and WHY, technology-agnostic.
3. **Plan** — `/new-plan <spec>`: HOW — API contract, data, file structure,
   edge cases. Required when the feature touches the API or persisted data.
4. **Tasks** — `/new-tasks <plan>`: the checklist next to the plan.
5. **Implement** — `/implement <tasks.md>`: test first, tick each task with
   evidence (commit hash, test counts).
6. **Verify** — `/verify`, then `/review` on the diff, then `/qa <spec>`
   against the running app.

A bugfix, refactor, dependency bump or cosmetic tweak skips 2–4 and goes
straight to code, with a line in `handoff/done.md` (and `HANDOFF.md` → Now if it changes).

The full rules for `docs/` (statuses, frontmatter, FR traceability) are in
[`docs/CLAUDE.md`](docs/CLAUDE.md).

## Architecture rules (both apps)

1. **Domain-driven layout.** Code is grouped by business domain
   (`features/<domain>/` in web, `modules/<domain>/` in api), never by
   technical type at the top level.
2. **One public entry per domain.** A domain exposes `index.ts`; other
   domains import only from it — no deep imports across domains.
3. **Thin edges.** Angular route files only lazy-load pages; Nest
   controllers only parse, delegate and map. Business rules live in
   stores/services.
4. **API-first.** The web app talks to the API over HTTP through one
   `<domain>.api.ts` per domain — no `HttpClient` in components.
5. **Validate at every boundary.** Request bodies (API), environment
   variables (both), and API responses that drive logic (web).
6. **Errors are part of the contract.** Every async view has loading,
   error and empty states; every API error carries a stable machine code.

## Naming

| Kind               | Pattern                       | Example                     |
| ------------------ | ----------------------------- | --------------------------- |
| Folders and files  | `kebab-case`                  | `recipe-detail/`            |
| Classes, types     | `PascalCase`                  | `RecipeStore`, `RecipeView` |
| Functions, vars    | `camelCase`                   | `loadRecipes`, `isLoading`  |
| Constants          | `UPPER_SNAKE_CASE`            | `MAX_PAGE_SIZE`             |
| Booleans           | `is/has/can/should` prefix    | `hasNextPage`               |
| File type suffixes | `<name>.<type>.ts`            | `recipe-card.component.ts`  |
| Tests              | next to the file, `.spec.ts`  | `recipe.store.spec.ts`      |
| e2e tests          | `apps/api/test/*.e2e-spec.ts` | `recipes.e2e-spec.ts`       |

App-specific suffixes (`.page.ts`, `.store.ts`, `.schemas.ts`, `.view.ts`…)
are listed in each app's `CLAUDE.md`. Why we keep type suffixes even though
the Angular CLI dropped them: [ADR-0001](docs/adr/0001-file-names-keep-type-suffixes.md).

## TypeScript

- `strict` everywhere, plus `noUncheckedIndexedAccess`. Never weaken a
  tsconfig to make an error go away.
- No `any` — use `unknown` and narrow. No `as` to silence the compiler.
  No non-null `!` without a guard on the line above.
- Exported functions and public methods declare their return type.
- `readonly` by default for class fields and arrays that are not mutated.
- Discriminated unions over boolean flags for state (`{ status: 'loading' } | …`).

## Definition of done

A task is done when **all** of these hold — and the evidence is written next
to its checkbox in `tasks.md`:

- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` are green
- [ ] the acceptance scenarios of the FRs it covers have tests
- [ ] loading / error / empty states exist for every async view it touches
- [ ] spec, plan and `HANDOFF.md` say what the code does (no drift)
- [ ] committed with a Conventional Commit message

## Git

- Branch per feature: `feat/<domain>-<feature>`, `fix/<short-name>`.
- **Conventional Commits, in English**: `feat(recipes): list with pagination`.
  Scope = domain. Body says _why_, not what.
- Small commits: one task from `tasks.md` ≈ one commit.
- No AI co-author trailers in commit messages.
- Commit or push only when the owner asks; never force-push a shared branch.

## Working with Claude in this repo

**Keep context small.** Every model call re-reads the whole context.

- Big docs are read **by section**: `grep -n "^## "` first, then Read with
  `offset` + `limit`. `.claude/hooks/big-file-guard.mjs` refuses a whole read
  of any file over 64 KB.
- Test and build output is cut to the tail and the failures
  (`… 2>&1 | tail -40`, `grep -E "FAIL|✗|Error"`), never the full log.
- While implementing, run only the tests of the files you touch; the full
  `pnpm verify` runs once at the end, and again only if a later fix touches
  shared code.
- Research in another area goes to a **fresh** subagent with a short prompt,
  never a fork of the current session.
- `.claude/hooks/format-on-edit.mjs` runs Prettier on every file Claude
  writes — do not hand-format.

**Agents** (`.claude/agents/`):

| Agent                   | When                                                           |
| ----------------------- | -------------------------------------------------------------- |
| `typescript-reviewer`   | every diff before a PR (`/review` runs it)                     |
| `silent-failure-hunter` | every diff with error handling, HTTP or async code             |
| `security-reviewer`     | auth, user input, file upload, secrets                         |
| `tdd-guide`             | starting a feature or a bugfix — writes the failing test       |
| `qa-tester`             | **only via `/qa <spec>`** — black-box, sees the spec, not code |

**Skills** (`.claude/skills/`): `spec-author`, `plan-author`, `adr-author`,
`docs-hygiene`, `angular-feature`, `nest-module`, `testing-strategy`.

## Journal

`HANDOFF.md` is the work journal. `docs/` says what the product must do; the
journal says what was built, why it was built that way, and what is still
wrong. Update it **as things happen** — a decision when it is made, not at
the end. A decision that lives only in a chat is lost.

Its long, append-only lists live in `handoff/`: `decisions.md`,
`deviations.md`, `done.md` (each past 64 KB — grep them, read by offset).
`HANDOFF.md` keeps Now, Known issues and Environment traps.

## Language

All files — code, comments, docs, commits — are in **English**. The owner's
words are recorded translated into English. No Cyrillic text belongs in the
repo, test data included: a test that needs non-Latin letters uses another
script (Greek, e.g. "φεγγάρι"), or builds the text from code points when it
must be Cyrillic. `pnpm lint` fails on a Cyrillic character in any tracked
text file (`scripts/check-no-cyrillic.mjs`).
