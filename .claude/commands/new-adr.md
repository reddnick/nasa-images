---
description: Scaffold a new Architectural Decision Record with the next number
argument-hint: <kebab-case-title>
---

Create a new ADR at `docs/adr/NNNN-$ARGUMENTS.md`.

Steps:

1. Follow the `adr-author` skill **first** to gate ADR-worthiness. If the
   decision is routine (no credible alternative ruled out, cheap to
   reverse), refuse and say why — it belongs in `HANDOFF.md` → Decisions.
2. Validate `$ARGUMENTS` is kebab-case (`a-z0-9-`).
3. Next number: the highest `docs/adr/[0-9]*.md` + 1, zero-padded to 4 digits.
4. Copy `docs/templates/adr.md` to `docs/adr/NNNN-$ARGUMENTS.md`. Frontmatter:
   `id: ADR-NNNN`, `title` (title case), `status: Proposed`, `date` today,
   `deciders` (`git config user.name`).
5. Add a row to the Index in `docs/adr/README.md`.
6. Continue with `adr-author`: Context → Decision → Consequences (with
   hidden costs) → at least two Alternatives.
