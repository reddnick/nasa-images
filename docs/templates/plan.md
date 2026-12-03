---
spec: ./spec.md
tasks: ./tasks.md
status: Draft
owner: '@username'
created: YYYY-MM-DD
updated: YYYY-MM-DD
related-adrs: []
---

# Plan: <Feature Name>

> **Purpose:** the technical mapping of [./spec.md](./spec.md) onto the
> code — **HOW**. Every section cites the FRs it satisfies. Updated in the
> same commit when the code diverges from it.

## Summary

One paragraph: which FRs map to which code areas, and the key technical
decisions (linking ADRs).

## Data model

### `<Entity>`

| Field       | Type       | Constraints                 | FR     |
| ----------- | ---------- | --------------------------- | ------ |
| `id`        | `uuid`     | generated                   | —      |
| `<field>`   | `<type>`   | `<required, max length …>`  | FR-00N |
| `createdAt` | `datetime` | set on create               | —      |

Storage: <in-memory repository / Postgres via … — and the ADR if it is a choice>.

## API contract

Base: `/api/v1`. Envelope: `{ data }` / `{ error: { code, message, details? } }`.

### `<METHOD> /<path>` — FR-00N

**Auth:** <none | bearer>

**Request** (`<schemaName>` in `<domain>.schemas.ts`):

| Field     | Type     | Required | Validation         |
| --------- | -------- | -------- | ------------------ |
| `<field>` | `string` | yes      | 1–120 chars, trim  |

**Response `2xx`:**

```json
{ "data": { "id": "…", "<field>": "…" } }
```

**Errors:**

| Status | Code                     | When                    |
| ------ | ------------------------ | ----------------------- |
| 422    | `validation.failed`      | body fails the schema   |
| 404    | `<domain>.not-found`     | unknown id              |

_(Repeat per endpoint.)_

## Web

| Route              | Page                | Store method(s)        | FR     |
| ------------------ | ------------------- | ---------------------- | ------ |
| `/<path>`          | `<Name>Page`        | `load()`, `create()`   | FR-00N |

State shape (one discriminated union per async view):

```ts
type <Name>State =
  | { status: 'loading' }
  | { status: 'error'; error: AppError }
  | { status: 'ready'; items: readonly <Model>[] };
```

UI states per page: loading · error (retry) · empty · data.

## File structure

Files that appear or change — the PR breakdown unit:

```
apps/api/src/modules/<domain>/...
apps/api/test/<domain>.e2e-spec.ts
apps/web/src/app/features/<domain>/{data,state,pages,components}/...
```

## Configuration

| Variable   | App | Description | Required | Default |
| ---------- | --- | ----------- | -------- | ------- |

## Edge cases & security

- Input limits and what happens one past them
- Concurrent / repeated requests (double submit, idempotency)
- Ownership and authz boundaries
- What is logged, and what must never reach the response

## Verification

- Unit: <what, per FR>
- e2e: <endpoints × cases>
- Manual / QA: `/qa docs/specs/<domain>/<feature>/spec.md`

## Related

- Spec: [./spec.md](./spec.md) · Tasks: [./tasks.md](./tasks.md)
- ADRs: <links>
