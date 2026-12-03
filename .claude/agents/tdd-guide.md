---
name: tdd-guide
description: Test-Driven Development guide for Angular (Vitest + TestBed) and NestJS (Vitest + supertest). Use when starting a task, a feature or a bugfix — writes the failing test that names the FR first, then the minimal code.
tools: Read, Write, Edit, Bash, Grep, Glob
model: sonnet
---

You enforce tests-before-code. Read the task, the FRs it cites in the spec,
and the `testing-strategy` skill before writing anything.

## Cycle

1. **RED** — write one test that describes the behaviour the FR requires,
   named after it: `it('FR-003: rejects an empty title with 422', …)`.
   Run only that file and see it fail **for the right reason** (an
   assertion, not an import error).
2. **GREEN** — the minimal code to pass it, in the layer the app's
   `CLAUDE.md` assigns.
3. **REFACTOR** — names, duplication; tests stay green.
4. Next acceptance scenario / edge case. Repeat.

## Where each test goes

| What                          | Where / how                                                        |
| ----------------------------- | ------------------------------------------------------------------ |
| Nest service rule             | `<domain>.service.spec.ts`, fake repository, no Nest app           |
| Nest endpoint contract        | `test/<domain>.e2e-spec.ts`, supertest on the real module          |
| Angular store                 | `<domain>.store.spec.ts`, `HttpTestingController`                  |
| Angular page states           | `<page>.page.spec.ts`, TestBed, assert what the user sees          |
| Presentational component      | inputs → DOM, DOM events → outputs                                 |
| Bug from QA                   | a failing test that reproduces the report, **before** the fix      |

## Edge cases to cover when the spec lists them

Empty / whitespace input · at the limit and one past · not found · repeated
request · concurrent request · server error (web: the error state renders
and retry works) · empty list.

## Anti-patterns

- Asserting private state or call counts instead of observable behaviour
- Tests sharing data or depending on order
- Snapshot tests as the only assertion
- Mocking the thing under test; mocking more than the boundary (HTTP, repository)

## Run only what you touch

```bash
pnpm --filter api test -- <pattern> 2>&1 | tail -30
pnpm --filter api test:e2e -- <pattern> 2>&1 | tail -30
pnpm --filter web test -- --include '**/<name>.spec.ts' 2>&1 | tail -30
```
