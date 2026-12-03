---
title: Query History
domain: search
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-03
plan: ./plan.md
related-adrs: [ADR-0002]
supersedes: null
---

# Feature Specification: Query History

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).

## User Scenarios & Testing _(mandatory)_

The user is the same person as in `search/typeahead-results`: someone who
searches an image library repeatedly and returns to phrases that worked.
This feature listens to completed searches (FR-007 of
`search/typeahead-results`) and feeds the search field.

### User Story 1 — Only searches that worked are remembered (Priority: P1)

The user searches several phrases over a session. Those that produced
results are remembered; typos, dead ends and half-typed words are not. A
phrase searched again is not duplicated — its record is refreshed.

**Why this priority:** the first requirement of this feature; a
history full of noise makes the suggestions of User Story 2 useless.

**Independent Test:** search "moon" (results), "xqzv" (nothing), "mars"
(results); open the history and see exactly "moon" and "mars"; search
"moon" again and see one "moon" entry with its use count at 2.

**Acceptance Scenarios:**

1. **Given** no history, **When** a search for "moon" completes with at
   least one match, **Then** "moon" is remembered with the time, the number
   of matches and a use count of 1.
2. **Given** no history, **When** a search for "xqzv" completes with zero
   matches, **Then** nothing is remembered.
3. **Given** no history, **When** a search for "moon" fails (source
   unreachable), **Then** nothing is remembered.
4. **Given** "moon" is remembered, **When** the user searches " Moon " and
   it completes with matches, **Then** there is still one entry, its use
   count is 2 and its time is updated.
5. **Given** the user pauses long enough on "moo" for it to complete with
   matches, **When** they continue to "moon" within the prefix window and it
   completes with matches, **Then** "moo" is replaced by "moon" — one entry,
   not two.
6. **Given** the history holds the maximum number of entries, **When** a
   new phrase is remembered, **Then** the least recently used entry is
   dropped.

---

### User Story 2 — Past phrases are suggested while typing (Priority: P1)

As the user types, a short list of past phrases that fit what has been
typed so far appears under the field. Matching is by words: every typed
word must start some word of the past phrase, in any order, so "land moo"
brings back "moon landing". Picking a suggestion runs that search at once.

**Why this priority:** the second half of the feature's requirement and the
visible payoff of remembering queries.

**Independent Test:** with "moon landing" and "mars rover" remembered, type
"land" and see "moon landing"; type "ro ma" and see "mars rover"; pick it
with Enter and see the results for "mars rover" without waiting for the
typing pause.

**Acceptance Scenarios:**

1. **Given** "moon landing" and "mars rover" are remembered, **When** the
   user types "land", **Then** the suggestions show "moon landing" with
   "land" highlighted and do not show "mars rover".
2. **Given** the same history, **When** the user types "ro ma", **Then**
   "mars rover" is suggested — words match in any order.
3. **Given** "moon", "moon landing" and "moon phases" are remembered with
   "moon landing" used most, **When** the user types "mo", **Then** the
   suggestions list all three, ordered by use count, then by recency.
4. **Given** suggestions are shown, **When** the user presses Arrow Down
   and Enter on "mars rover", **Then** the field reads "mars rover", the
   search starts immediately and the entry's use count increases.
5. **Given** suggestions are shown, **When** the user clicks one, **Then**
   the same happens as with Enter.
6. **Given** suggestions are shown, **When** the user presses Escape or
   moves focus away, **Then** the suggestions close and the typed phrase
   stays as it is.
7. **Given** the field is focused and empty, **When** nothing is typed,
   **Then** the most recently used phrases are suggested.
8. **Given** the typed phrase equals a remembered phrase exactly, **When**
   suggestions are computed, **Then** that phrase is not suggested again.

---

### User Story 3 — The history survives a reload and can be cleaned (Priority: P2)

The user comes back the next day in the same browser and their phrases are
still suggested. A phrase they no longer want can be removed from the
suggestions; the whole history can be cleared.

**Why this priority:** without persistence the feature only works inside
one tab; without removal a wrong phrase haunts the user. Both are cheap,
neither is a core requirement.

**Independent Test:** remember two phrases, reload, see them suggested;
remove one with its "remove" control, reload, see only the other; clear
all, confirm, see no suggestions.

**Acceptance Scenarios:**

1. **Given** phrases are remembered, **When** the page is reloaded in the
   same browser, **Then** the same phrases, use counts and order are back.
2. **Given** a suggestion is shown, **When** the user activates its
   "remove" control, **Then** it disappears from the suggestions and from
   the history without running a search.
3. **Given** phrases are remembered, **When** the user chooses "clear
   history" and confirms, **Then** the history is empty and the field
   shows no suggestions.
4. **Given** the saved history is unreadable (corrupted or from an older
   version), **When** the page loads, **Then** the app starts with an empty
   history and no error is shown to the user.
5. **Given** the page is open in two tabs, **When** a phrase is remembered,
   removed or the history is cleared in one tab, **Then** the other tab's
   suggestions show the change without a reload, and a later search there
   does not bring removed phrases back or drop the new ones (FR-025).

---

### User Story 4 — Opening an image strengthens its phrase (Priority: P3)

A phrase from which the user actually opened an image counts for more than
one they only glanced at.

**Why this priority:** a cheap signal that makes "meaningful" mean more
than "had results"; purely a ranking refinement.

**Independent Test:** search "moon" and "mars" once each; open an image
from "mars"; type "m" and see "mars" ranked above "moon".

**Acceptance Scenarios:**

1. **Given** "moon" and "mars" each used once, **When** the user opens an
   image from the "mars" results, **Then** "mars" ranks above "moon" for
   the same typed prefix.

---

### Edge Cases

- A phrase with a single character after normalisation cannot be searched
  (`search/typeahead-results` FR-004), so it is never remembered.
- Two phrases differ only in word order ("moon landing" vs "landing
  moon") → two entries; both are suggested for "la mo".
- A typed word matches the same word of a phrase twice ("mo mo") → each
  typed word must match a distinct word of the phrase; "moon" alone does
  not match "mo mo", "moon mode" does.
- The user types faster than suggestions compute → the list always
  reflects the latest typed text, never an older one.
- The history is at its maximum and the oldest entries are also the most
  used → least recently **used** wins the eviction, not least used.
- Suggestions and the hint about minimum length appear together → the
  suggestions take the space; the hint is shown only when there are no
  suggestions.
- A remembered phrase stops matching anything later (the source changed)
  → it is still suggested; the following search simply shows the empty
  state and the entry's match count becomes zero without removing it. When the
  user chose it from the suggestions, it also counts as a use (FR-014).

## Requirements _(mandatory)_

### Functional Requirements

**Remembering**

- **FR-001**: A phrase MUST be remembered only when its search completed
  with at least one match; failed searches, zero-match searches and
  phrases below the minimum length MUST NOT be remembered.
- **FR-002**: The identity of a remembered phrase MUST be its normalised
  form (as defined in `search/typeahead-results` FR-002); remembering an
  existing phrase MUST update its use count, last-used time and last match
  count instead of adding a duplicate.
- **FR-003** _(changed 2026-12-03)_: When a phrase is remembered — new, or
  already in the history and used again — and it starts with the phrase
  that was remembered immediately before it, and that earlier phrase was
  remembered less than 10 seconds ago and used only once, the earlier
  phrase MUST be removed; the new phrase is kept or refreshed as usual.
- **FR-004**: The history MUST hold at most 100 phrases; when full, the
  least recently used phrase MUST be dropped first.
- **FR-005**: Each remembered phrase MUST carry: the normalised phrase,
  its words, first-used time, last-used time, use count, last match count.
- **FR-006**: Opening an image from a search MUST count as one extra use of
  that search's phrase for ranking.

**Suggesting**

- **FR-007**: While the field has focus, suggestions MUST be computed from
  the typed text on every change and shown beneath the field; at most 8
  suggestions MUST be shown.
- **FR-008**: Matching MUST be by words: the typed text and each
  remembered phrase are split into words; a phrase matches when every
  typed word is the beginning of a distinct word of the phrase, in any
  order. Matching MUST be case-insensitive.
- **FR-009**: A phrase that does not match every typed word MUST NOT be
  suggested.
- **FR-010** _(changed 2026-12-03)_: Suggestions MUST be ordered by use
  count (with FR-006 weight) descending, then last-used time descending.
  (The former "exact phrase match first" could never apply: FR-012 removes
  the phrase equal to the typed text.)
- **FR-011**: With the field focused and empty, the 8 most recently used
  phrases MUST be suggested.
- **FR-012**: A phrase equal to the current normalised typed text MUST NOT
  be suggested.
- **FR-013**: The matched parts of each suggestion MUST be visually
  highlighted.
- **FR-014** _(changed 2026-12-03)_: Choosing a suggestion (click, tap,
  Enter on the highlighted one) MUST put the phrase in the field and start
  its search immediately, without waiting for the typing pause; the chosen
  entry's use count and last-used time MUST increase on completion as in
  FR-002 — also when that search now finds nothing (a choice is a use; its
  match count becomes zero). A phrase typed by hand that finds nothing is
  still not a use (FR-001).
- **FR-015**: Arrow Down from the field MUST highlight the first
  suggestion; Arrow Up / Down MUST move the highlight; Escape MUST close
  the suggestions without changing the field; typing MUST keep the field
  focused and re-filter.
- **FR-016**: Suggestions MUST close when the field loses focus, when a
  suggestion is chosen, and when none matches.
- **FR-017**: Suggestions MUST never block or delay the search itself: the
  typed phrase still searches after the pause as in
  `search/typeahead-results`, whether or not suggestions are open.
- **FR-018**: The suggestions MUST be exposed to assistive technology as a
  list bound to the field: the number of suggestions is announced when it
  changes, and the highlighted suggestion is announced as it moves.

**Managing**

- **FR-019**: Each suggestion MUST offer a "remove" control that deletes
  the phrase from the history without starting a search.
- **FR-020** _(changed 2026-12-03)_: Users MUST be able to clear the whole
  history, after a confirmation. The confirmation MUST start on the choice
  that keeps the history, so pressing Enter at once clears nothing; after
  clearing, the focus MUST return to the search field.
- **FR-021**: The history MUST survive a reload and a browser restart on
  the same device and browser profile, and MUST be restored before the
  first suggestions are computed.
- **FR-022** _(changed 2026-12-03)_: Unreadable or outdated saved history
  MUST be discarded silently; the app MUST start with an empty history and
  keep working. Saved phrases that are readable but not in normalised form
  MUST be normalised on load; records that become equal MUST be merged into
  one (use and open counts added, earliest first use, latest last use), and
  phrases that become shorter than the minimum MUST be dropped.
- **FR-025** _(added 2026-12-03)_: When the history changes in another tab
  or window of the same browser profile, an open page MUST show the changed
  history without a reload, so moving between tabs never loses phrases
  remembered in another one.

**Performance**

- **FR-023**: Suggestions for 100 remembered phrases MUST be ready within
  50 ms of a keystroke.
- **FR-024**: The word breakdown of remembered phrases MUST be computed
  when the history changes, not on every keystroke.

### Key Entities _(if the feature involves data)_

- **Remembered Phrase**: a normalised phrase that produced results —
  identity is the phrase itself; carries its words, first- and last-used
  times, use count, extra weight from opened images, last match count.
- **History**: the bounded, ordered collection of Remembered Phrases, at
  most 100, least recently used dropped first; survives reloads on the
  same browser.
- **Suggestion**: a Remembered Phrase chosen for the current typed text,
  with the ranges of its words that matched and its rank.
- **Typed Text**: what is currently in the field, split into words for
  matching; not stored.

## Success Criteria _(mandatory)_

- **SC-001**: After searching "moon", "xqzv", "mars", "moon" the history
  holds exactly two phrases and "moon" has a use count of 2.
- **SC-002**: Typing "land moo" with "moon landing" remembered shows it as
  the first suggestion.
- **SC-003**: With 100 remembered phrases, suggestions appear within 50 ms
  of each keystroke.
- **SC-004**: Reloading the page keeps every remembered phrase and its
  order.
- **SC-005**: No action — search, pick, remove, clear, reload — ever
  produces two entries with the same normalised phrase.
- **SC-006**: Picking a suggestion shows its results within the time of a
  single search round-trip, with no typing pause added.
- **SC-007**: The whole flow — type, pick with the keyboard, remove, clear
  — is completable without a mouse, and an automated accessibility audit
  reports no "serious" or "critical" violation.

## Assumptions

- Completed searches are reported by `search/typeahead-results` (its
  FR-007) with the normalised phrase and the number of matches; this
  feature does not search on its own.
- The source has no suggestion service of its own; all suggestions come
  from the user's own history.
- One person uses the browser profile, possibly in several tabs at once
  (FR-025); the history is not shared between users until accounts exist
  (tier 2), when it will be synchronised per user. Two tabs changing the
  history within the same quarter of a second may still lose one change.
- Phrases are English words separated by spaces; punctuation is treated
  as a word separator.

## Out of Scope

- Suggestions from the source or from other users' searches.
- Spelling correction, stemming or synonyms in matching.
- Grouping suggestions by date or category.
- Synchronising the history across devices or accounts — tier 2
  (`sync/user-data`).
- Exporting or importing the history.
- Remembering which images were opened; only the phrase gets the weight
  (FR-006).

## Open Questions

None. The seven proposed defaults were accepted by the owner on 2026-12-03
("all defaults OK") — `HANDOFF.md` → Decisions.

## Related

- Plan: [./plan.md](./plan.md)
- ADRs: [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md)
- Upstream: [`search/typeahead-results`](../typeahead-results/spec.md)
  (FR-002 normalisation, FR-007 search outcome)
- Downstream: `sync/user-data` (tier 2)
