---
name: testing-strategy
description: What to test, where, and how in this Angular + NestJS repo — test pyramid per app, FR-named tests, the four UI states, e2e contract checks, and how to run only the tests you touch. Use before writing any test.
---

# testing-strategy

## Principle

Tests prove the **spec**, not the implementation. Every FR has at least one
test whose name starts with its id, so `grep -rn "FR-004"` finds the proof.

## Pyramid

| Layer                   | App | Tool                       | Covers                                         |
| ----------------------- | --- | -------------------------- | ---------------------------------------------- |
| Service unit            | api | Vitest                     | every domain rule and error code               |
| Endpoint e2e            | api | Vitest + supertest         | status, envelope, 422 details, 404, auth       |
| Store unit              | web | Vitest + HttpTestingController | each action, each state of the union       |
| Page                    | web | Vitest + TestBed           | what the user sees in each of the four states  |
| Component               | web | Vitest + TestBed           | inputs → DOM, events → outputs                 |
| Black-box               | all | `/qa <spec>`               | the spec against the running app               |

No test for: framework wiring that the compiler checks, trivial getters,
third-party behaviour.

## Rules

- **Arrange–Act–Assert**, one behaviour per `it`.
- **Own data per test** — no shared mutable fixtures, no order dependence.
- **Query by what the user perceives**: role, label, text — not CSS
  classes or component internals.
- **Mock only the boundary**: HTTP (`HttpTestingController`) in web, the
  repository in api unit tests. e2e uses the real module.
- **Error paths are first-class**: for each happy test ask "and when it
  fails?" — the web error state with retry, the api error code.
- **A QA bug** becomes a failing test before the fix, named after the
  report finding.

## Web store test shape

```ts
describe('RecipeStore', () => {
    let store: RecipeStore;
    let http: HttpTestingController;

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [RecipeStore, provideHttpClient(), provideHttpClientTesting()],
        });
        store = TestBed.inject(RecipeStore);
        http = TestBed.inject(HttpTestingController);
    });
    afterEach(() => http.verify());

    it('FR-001: shows recipes after loading', async () => {
        const done = store.load();
        http.expectOne('/recipes').flush({ data: [{ id: '1', title: 'Soup', createdAt: '2026-01-01T00:00:00Z' }] });
        await done;
        expect(store.view()).toMatchObject({ status: 'ready', items: [{ title: 'Soup' }] });
    });

    it('FR-001: shows an error when the server fails', async () => {
        const done = store.load();
        http.expectOne('/recipes').flush({ error: { code: 'internal.error', message: 'x' } }, { status: 500, statusText: 'x' });
        await done;
        expect(store.view().status).toBe('error');
    });
});
```

## Running only what you touch

```bash
pnpm --filter api test -- recipe.service 2>&1 | tail -30
pnpm --filter api test:e2e -- recipes 2>&1 | tail -30
pnpm --filter web test -- --include '**/recipe.store.spec.ts' 2>&1 | tail -30
```

The full `pnpm verify` runs once at the end of a feature.
