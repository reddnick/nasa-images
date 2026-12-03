---
title: <Feature Name>
domain: <domain>
status: Draft
owner: '@username'
created: YYYY-MM-DD
updated: YYYY-MM-DD
plan: ./plan.md
related-adrs: []
supersedes: null
---

# Feature Specification: <Feature Name>

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).

## User Scenarios & Testing _(mandatory)_

<!--
Stories are PRIORITIZED (P1, P2, P3) and INDEPENDENTLY TESTABLE: shipping
only P1 is already a viable slice of value.
-->

### User Story 1 — <Brief Title> (Priority: P1)

<The user journey in plain language.>

**Why this priority:** <the value; why it comes first>

**Independent Test:** <how to verify this story alone>

**Acceptance Scenarios:**

1. **Given** <initial state>, **When** <action>, **Then** <expected outcome>
2. **Given** <initial state>, **When** <action>, **Then** <expected outcome>

---

### User Story 2 — <Brief Title> (Priority: P2)

<The user journey.>

**Why this priority:** <value>

**Independent Test:** <how to verify alone>

**Acceptance Scenarios:**

1. **Given** <initial state>, **When** <action>, **Then** <expected outcome>

---

### Edge Cases

- What happens when <the list is empty / the input is at its limit>?
- How does the system behave when <the server is unreachable / slow>?
- What does the user see when <they have no permission / the item is gone>?

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: Users MUST be able to <capability>.
- **FR-002**: The system MUST <behaviour>.
- **FR-003**: The system MUST <validation rule, stated as an outcome>.

_Mark what is unclear — it blocks `Approved`:_

- **FR-00N**: The system MUST <…> [NEEDS CLARIFICATION: <what is missing>]

### Key Entities _(if the feature involves data)_

- **<Entity>**: <what it represents, in domain language; its key attributes>
- **<Entity>**: <its relationships>

## Success Criteria _(mandatory)_

<!-- Measurable and technology-agnostic. -->

- **SC-001**: <e.g. "A user finds a recipe by name in under 10 seconds">
- **SC-002**: <e.g. "Every list shows a clear state when empty or failed">

## Assumptions

- <Assumption about users, data volume, environment>
- <What is reused from outside the feature>

## Out of Scope

- <Explicit non-goal — every feature has some>

## Open Questions

- [ ] <Question that blocks `Approved`, and who answers it>

## Related

- Plan: [./plan.md](./plan.md)
- ADRs: <links once decided>
