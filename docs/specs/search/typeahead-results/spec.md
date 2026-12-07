---
title: Typeahead Results
domain: search
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-06
plan: ./plan.md
related-adrs: [ADR-0002, ADR-0003, ADR-0005]
supersedes: null
---

# Feature Specification: Typeahead Results

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).

## User Scenarios & Testing _(mandatory)_

The user is anyone exploring a public image library of several hundred
thousand photographs by typing words: the interviewer checking the
reference, or a candidate comparing their solution against it.

### User Story 1 — Search as you type (Priority: P1)

The user lands on the search page, the search field already has focus, and
starts typing. The list of matching images appears and refines itself as
the phrase grows. There is no search button and no need to press Enter.
Typing fast never shows results for an intermediate phrase; what is on
screen always belongs to the phrase currently in the field.

**Why this priority:** this is the assignment's first requirement and the
entry point of every other feature; nothing else is usable without it.

**Independent Test:** open the page, type a phrase, see results without any
further action; type quickly and confirm no flicker of intermediate
results; clear the field and confirm the list returns to its initial state.

**Acceptance Scenarios:**

1. **Given** the page has just loaded, **When** the user types "moon" and
   pauses, **Then** within the pause threshold plus a typical network
   round-trip the list shows images matching "moon" and the total number
   of matches.
2. **Given** the user types "mo", then "moo", then "moon" without pausing
   between keystrokes, **When** the results arrive, **Then** only results
   for "moon" are ever shown and only one search was made.
3. **Given** results for "moon" are shown, **When** the user continues to
   "moon landing" and pauses, **Then** the list is replaced by results for
   "moon landing"; a late answer for "moon" never overwrites them.
4. **Given** results are shown, **When** the user clears the field,
   **Then** the list returns to the initial state, any search still in
   flight is abandoned, and no stale results reappear later.
5. **Given** the user types a phrase shorter than the minimum length,
   **When** they pause, **Then** no search is made and the page shows a
   short hint about the minimum length.
6. **Given** the user types " Moon " (with extra spaces and capitals),
   **When** results arrive, **Then** they are identical to the results of
   "moon", and switching between the two spellings does not trigger a
   second search.
7. **Given** the user searched "moon", moved on to "mars", and returns to
   "moon" within the cache lifetime, **When** they pause, **Then** the
   "moon" results appear immediately, without a new request.
8. **Given** the page has just loaded, **When** nothing has been typed,
   **Then** the list area shows the title "Search the NASA image library"
   and no sentence about how results appear (FR-018, changed 2026-12-06).

---

### User Story 2 — Browse a long result list in batches (Priority: P1)

A phrase like "moon" matches tens of thousands of images. The user scrolls
through them as one continuous list. Results arrive in batches: the next
batch is fetched before the user reaches the end of what is loaded, so the
list rarely shows a gap. The list stays smooth however many rows are
loaded.

**Why this priority:** the assignment demands batch-based pagination with
bounded rendering; it is the main performance claim of the reference.

**Independent Test:** search a phrase with more than 1 000 matches, scroll
to the bottom repeatedly, watch batches append without duplicates or jumps,
and confirm the frame rate stays smooth after thousands of rows.

**Acceptance Scenarios:**

1. **Given** "moon" has 20 000 matches and the first batch is shown,
   **When** the user scrolls to within the prefetch distance of the last
   loaded row, **Then** the next batch is requested and appended in order,
   with a "loading more" indicator at the end of the list while it loads.
2. **Given** a batch is already being fetched, **When** the user keeps
   scrolling at the bottom, **Then** no second request for the same batch
   is made.
3. **Given** all matches are loaded, **When** the user reaches the end,
   **Then** the list ends with a clear "end of results" marker and no
   further requests are made.
4. **Given** a phrase has more matches than the source lets a user browse,
   **When** the browsable maximum is reached, **Then** the list ends with a
   message saying how many results were shown and that a narrower phrase
   would reveal the rest.
5. **Given** 2 000 rows are loaded, **When** the user scrolls through them,
   **Then** scrolling stays smooth (SC-004) and the scrollbar reflects the
   full loaded length.
6. **Given** results are shown, **When** the window is resized or rotated,
   **Then** the list re-flows without losing the user's scroll position or
   loaded rows.

---

### User Story 3 — Know what is going on (Priority: P2)

Whatever happens behind the scenes — slow network, an outage, a phrase that
matches nothing — the user always sees a state they understand and a way
forward.

**Why this priority:** required by the project's definition of done (every
async view has loading, error and empty states) and it is where most
candidate solutions fall short.

**Independent Test:** block the network and search; search nonsense; search
on a throttled connection; confirm each state renders and the retry works.

**Acceptance Scenarios:**

1. **Given** a search is in progress, **When** the first results have not
   arrived yet, **Then** the list area shows a loading state that does not
   shift the layout when results replace it.
2. **Given** the source is unreachable, **When** the retries are exhausted,
   **Then** the user sees a plain-language error with a "Try again" action,
   and the action repeats the same search.
3. **Given** the source answers "nothing matches", **When** the results
   arrive, **Then** the user sees an empty state naming the phrase.
4. **Given** a later batch fails while earlier rows are shown, **When** the
   error occurs, **Then** the earlier rows stay, the error appears at the
   end of the list with a "Try again" action, and retrying fetches only the
   missing batch.
5. **Given** the source rejects a request temporarily (rate limit or server
   error), **When** the request fails, **Then** it is retried automatically
   with increasing delays before any error is shown.
6. **Given** the user opens an address the app does not have (a typo, a
   stale link), **When** the app loads, **Then** it shows "Page not found"
   with a link to the search page, and the address stays as typed (FR-028,
   changed 2026-12-06).

---

### User Story 4 — Open a result (Priority: P2)

A row shows enough to recognise the image — a thumbnail, a title and a
date. Activating a row opens the image in the viewer defined by the
`annotations/polygon-editor` feature.

**Why this priority:** it is the required hand-off (activating a row opens
the image in a dialog) and the entry point of the drawing feature;
without it the list is a dead end.

**Independent Test:** click a row and confirm the viewer opens with that
row's image; press Enter on a focused row and confirm the same.

**Acceptance Scenarios:**

1. **Given** results are shown, **When** the user clicks or taps a row,
   **Then** the viewer opens for that row's image.
2. **Given** a row has keyboard focus, **When** the user presses Enter or
   Space, **Then** the viewer opens for that row's image.
3. **Given** a row's thumbnail fails to load, **When** the row renders,
   **Then** a neutral placeholder of the same size appears and the row is
   still activatable.

---

### User Story 5 — Keyboard and assistive technology (Priority: P3)

The whole flow works without a mouse and is announced to a screen reader.

**Why this priority:** part of "style the UI professionally"; cheap to
build in from the start, costly to retrofit.

**Independent Test:** complete User Stories 1, 2 and 4 with the keyboard
only; run an automated accessibility audit on the page with results shown.

**Acceptance Scenarios:**

1. **Given** the field has focus and results are shown, **When** the user
   presses Arrow Down, **Then** focus moves to the first row; further Arrow
   Down / Up moves between rows; Escape returns focus to the field.
2. **Given** results arrive, **When** the list updates, **Then** a screen
   reader announces the phrase and the number of matches once, not per row.

---

### Edge Cases

- The phrase is only spaces or punctuation → treated as empty (initial
  state), no search.
- The phrase has punctuation but fewer than 2 letters or digits ("a!") →
  too short: the minimum hint, no search (FR-004, changed 2026-12-03).
- The phrase reaches the maximum length of 100 characters → the field stops
  accepting input and says why.
- The source returns a total count that later shrinks or grows between
  batches → the list trusts the latest count and never shows duplicates.
- The same batch is requested twice because of a fast scroll → one request.
- The user searches the same phrase after the cache lifetime → a fresh
  request; stale rows are replaced, not merged.
- The user leaves the page and comes back within the session → the last
  phrase and loaded rows are shown again without a request; the scroll
  position is restored.
- A result has no usable thumbnail or no larger image → the row shows a
  placeholder; activation still opens the viewer, which handles the missing
  image.
- The device is narrow (360 px) → one-column rows, no horizontal scroll.
- The user has "reduce motion" enabled → no animated transitions in the
  list.
- The address is not one of the app's pages (`/nope`, a deeper address
  under the search page) → "Page not found" with a link to the search page;
  the address is kept (FR-028, changed 2026-12-06).

## Requirements _(mandatory)_

### Functional Requirements

**Searching**

- **FR-001**: The list MUST update from typing alone — no button, no Enter.
- **FR-002**: Phrases MUST be normalised before use: leading and trailing
  whitespace removed, inner whitespace collapsed to one space,
  case-insensitive. Two phrases equal after normalisation MUST be one
  search.
- **FR-003**: A search MUST start only after the user has stopped typing for
  the pause threshold of 300 ms; keystrokes within the threshold MUST NOT
  produce requests.
- **FR-004** _(changed 2026-12-03)_: A phrase with fewer than 2 letters or
  digits MUST NOT trigger a search — spaces and punctuation do not count
  toward the minimum, so "a!" and "?x" are too short while "mo" and "3d"
  are not; the page MUST show a hint stating the minimum. A phrase MUST NOT
  exceed 100 characters.
- **FR-005**: The results on screen MUST always belong to the current
  phrase. When the phrase changes, the previous search MUST be abandoned
  and its late answer discarded.
- **FR-006**: Clearing the field MUST return the page to the initial state,
  abandon any search in flight and release the previous results from view.
- **FR-007**: When a search completes, the system MUST record its outcome
  (normalised phrase, total matches, time) so that other features (query
  history) can act on it; a search with zero matches MUST be distinguishable
  from a failed one.

**Batches**

- **FR-008**: Results MUST load in batches of 50, in the source's order,
  each batch appended after the previous.
- **FR-009**: The next batch MUST be requested automatically when the user
  scrolls to within 40 rows of the last loaded row (changed 2026-12-04,
  from 10, so a fast scroll does not reach the end before the batch
  arrives), and MUST NOT be requested while the same batch is already in
  flight.
- **FR-010**: The list MUST show the loaded and total counts ("50 of 20 299")
  and, when every match is loaded, an end-of-results marker.
- **FR-011**: When the source's browsable maximum is reached before the
  total, the list MUST end with a message giving the number shown and
  suggesting a narrower phrase.
- **FR-012**: A row MUST have a constant height, so that the list length and
  scroll position are exact before images load.

**Performance**

- **FR-013**: The number of rows present on screen MUST stay bounded by the
  viewport plus a small buffer, whatever the number of loaded rows.
- **FR-014**: Results of a phrase and batch already fetched in the session
  MUST be served from memory for 5 minutes after fetching, with no request.
  The cache MUST hold at most 50 phrases and discard the least recently
  used phrase first.
- **FR-015**: Two identical requests started while the first is in flight
  MUST share one answer.
- **FR-016**: Thumbnails MUST load lazily (only when near the viewport),
  reserve their space before loading, and fall back to a placeholder on
  failure.
- **FR-017**: Transient failures (temporary rejection, server error, lost
  connection) MUST be retried automatically twice — after 500 ms, then
  after 1 500 ms — before an error state is shown; client-side mistakes (a
  rejected phrase) MUST NOT be retried.

**States and feedback**

- **FR-018** _(changed 2026-12-06)_: The list area MUST render exactly one
  of: initial hint, loading, results (with optional "loading more", "end",
  "maximum reached" or "batch failed" tail), empty, error. Each state MUST
  be visually distinct and keep the layout stable. The initial hint MUST
  be the title "Search the NASA image library" alone; it MUST NOT carry
  the sentence "Results appear as you type — no button, no Enter." (owner,
  2026-12-06: "I would remove that"). Searching from typing alone (FR-001)
  is unchanged; only the sentence that described it goes.
- **FR-019**: Every error state MUST offer a "Try again" action that repeats
  only the failed search or batch.
- **FR-020**: The empty state MUST name the phrase that matched nothing.
- **FR-021**: Returning to the page within the session MUST restore the last
  phrase, loaded rows and scroll position without a request.

**Rows and activation**

- **FR-022**: A row MUST show the thumbnail, title and date of the result,
  and the originating centre when known.
- **FR-023**: A row MUST be activatable by click, tap, Enter and Space;
  activation opens the image viewer of `annotations/polygon-editor` for that
  result.
- **FR-024**: Rows MUST be reachable with the keyboard from the field (Arrow
  Down into the list, Arrow Up / Down between rows, Escape back to the
  field).

**Presentation**

- **FR-025**: The page MUST be usable from 360 px wide to desktop widths
  with no horizontal scrolling.
- **FR-026**: Colours SHOULD follow the system light/dark preference.
- **FR-027**: Phrase, match count and state changes SHOULD be announced to
  assistive technology once per change.

**Addresses**

- **FR-028** _(changed 2026-12-06)_: Opening an address that is not one of
  the app's pages MUST show a "Page not found" page: a heading "Page not
  found", one sentence saying the address does not exist in the app, and a
  link "Go to search" to the search page. The address MUST stay exactly as
  typed — no redirect. The page MUST have its own document title, MUST be
  usable at 360 px wide without horizontal scrolling, and its link MUST be
  reachable and followable with the keyboard alone. The app MUST become
  ready on it as on any other page, with no error reported.

### Key Entities _(if the feature involves data)_

- **Search Phrase**: what the user typed (raw) and its normalised form; the
  normalised form is the identity of a search.
- **Search**: one normalised phrase and its progress — status (idle,
  loading, loaded, failed), total matches reported by the source, the
  batches loaded so far, the browsable maximum, time of completion.
- **Batch**: a numbered slice of a search's results of the fixed batch
  size; belongs to exactly one search; has its own status so a failed tail
  can be retried alone.
- **Result**: one image of the library — stable identifier, title, date,
  originating centre or author, a thumbnail, and one or more larger images
  with their pixel dimensions (used later by the viewer to keep polygons
  proportional).
- **Result Cache**: the searches and batches remembered during the session,
  each with the time it was fetched; bounded, least recently used phrase
  dropped first.

## Success Criteria _(mandatory)_

- **SC-001**: On a typical mobile connection, the first results appear no
  later than 1 s after the user stops typing (pause threshold included).
- **SC-002**: Typing a 10-character phrase at 5 characters per second
  produces exactly one search request.
- **SC-003**: Switching back to a phrase searched within the cache lifetime
  shows its results in under 100 ms with zero network requests.
- **SC-004**: With 2 000 rows loaded, scrolling keeps 95 % of frames under
  16 ms, and no more than three viewports' worth of rows exist at any time.
- **SC-005**: Scrolling from the top to the 1 000th row of a 20 000-match
  phrase issues exactly the number of batch requests needed (1 000 / batch
  size) plus the one prefetch FR-009 requires at the end, with no
  duplicates. (changed 2026-12-03 — QA SPEC-CONFLICT: the prefetch
  distance makes the extra request unavoidable)
- **SC-006**: Every state in FR-018 is reachable in a test and visible in
  the running app; each has an automated test naming its FR.
- **SC-007**: An automated accessibility audit of the page with results
  shown reports no violations of the "serious" or "critical" level; the
  page's performance score is 90 or above on a throttled mobile profile.
- **SC-008**: The whole flow — type, scroll, open — is completable with the
  keyboard alone.

## Assumptions

- The data source is the NASA Image and Video Library (decision of
  2026-12-03). It needs no credentials, reports the total number of matches,
  lets a user browse at most 10 000 results per phrase, and returns for
  every result a thumbnail and usually one or more larger images with known
  pixel dimensions (99 of 100 sampled results).
- Only still images are searched; video and audio items are excluded from
  results.
- Phrases are typed in English; no stemming or spelling correction is
  expected beyond what the source does.
- The user's session is a browser tab; "within the session" means until
  the tab is closed or reloaded.
- Query history and suggestions (`search/query-history`) and the image
  viewer with polygons (`annotations/polygon-editor`) are separate features
  that consume what this one produces (FR-007, FR-023).

## Out of Scope

- Saving and suggesting past queries — `search/query-history`.
- The image viewer, drawing, moving and rotating polygons —
  `annotations/polygon-editor`.
- Reflecting the phrase in the page address for sharing — a later feature.
- Working offline or installing the app — a later feature.
- Filters (year, centre, media type), sorting, grid layout, infinite
  "load previous".
- User accounts, cross-device history — tier 2.
- A search service of our own in front of the public source — ruled out on
  2026-12-03 (the web app calls the source directly).
- Translations; the interface is in English.
- Analytics or telemetry of searches.

## Open Questions

None. The eight proposed limits were accepted by the owner on 2026-12-03
("all defaults OK") — `HANDOFF.md` → Decisions.

## Related

- Plan: [./plan.md](./plan.md)
- ADRs: [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md),
  [ADR-0003](../../../adr/0003-nasa-images-over-other-public-apis.md)
- Downstream: `search/query-history`, `annotations/polygon-editor`
