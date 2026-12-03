---
name: adr-author
description: Gates whether a decision deserves an Architectural Decision Record, then guides writing it (Context, Decision, Consequences with hidden costs, Alternatives). Use on /new-adr or when editing docs/adr/NNNN-*.md.
---

# adr-author

ADRs are scarce by design. First **gate**, then guide.

## Gate — at least one must be true

- It rules out a credible alternative ("X over Y").
- Reversing it later is expensive (data migration, wide refactor, lock-in).
- A new contributor would reasonably ask "why?" and the code cannot answer.

None true → refuse: it is a routine choice that follows from the
conventions. A one-line entry in `HANDOFF.md` → Decisions is enough.

Typical ADR-worthy choices in this stack: storage (in-memory vs Postgres,
which ORM), state management (plain signal stores vs a library), auth
model, monorepo vs separate repos, shared contracts package, deviations
from the official style guides.

## Writing

1. **Context** — one paragraph, ≤ 5 sentences: forces, problem,
   constraints, prior state.
2. **Decision** — one sentence, then one paragraph.
3. **Consequences** — easier / harder / **hidden costs**. Hidden costs are
   the most common omission; never leave them out.
4. **Alternatives** — at least two, one-clause rejection reason each. No
   alternatives → probably not ADR-worthy; go back to the gate.
5. **Referenced by** — specs and plans that cite it; keep it current.

## Lifecycle

`Proposed` → `Accepted` when merged → `Superseded by ADR-NNNN` (update the
old one with a forward link; never delete) or `Deprecated`. Never reuse a
number.
