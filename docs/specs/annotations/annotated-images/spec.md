---
title: Annotated Images
domain: annotations
status: Draft
owner: '@reddnick'
created: 2026-12-06
updated: 2026-12-06
plan: ./plan.md
related-adrs: []
supersedes: null
---

# Feature Specification: Annotated Images

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).

## User Scenarios & Testing _(mandatory)_

The user is the same person as in `search/typeahead-results` and
`annotations/polygon-editor`: someone who draws polygons over images of
the library and later wants to find those images again. Today the only way
back to an annotated image is to search a phrase that brings it up again
and to recognise it among the results. Since `sync/user-data`, an image
annotated on another device may never appear in any search made on this
one. The owner's words (2026-12-06, `handoff/decisions.md`): a button next
to the clear button, "so you know where polygons are already saved".

Terms used below:

- **Annotated image** — an image of the library with at least one polygon
  (the Annotated Image of `annotations/polygon-editor`, the same one
  `sync/user-data` counts toward its quota).
- **Images control** — the control "Images with polygons" next to "Clear
  history" (`search/query-history` FR-020).
- **Images panel** — what the images control opens: the list of annotated
  images.

### User Story 1 — See which images have polygons (Priority: P1)

The user has drawn polygons on several images over a few sessions, each
found by a different phrase. Next to "Clear history" they find "Images with
polygons"; it opens a panel listing each of those images with its title, a
thumbnail and how many polygons it has.

**Why this priority:** it is the owner's request; without the list there is
nothing to open (User Story 2).

**Independent Test:** draw 1, 2 and 3 polygons on three images found by
three different phrases; clear the field; open the panel and see exactly
those three images with their titles, thumbnails and counts; remove all
polygons of one image and see the panel list two.

**Acceptance Scenarios:**

1. **Given** images A, B and C hold 1, 2 and 3 polygons, **When** the user
   activates "Images with polygons", **Then** a panel lists exactly A, B
   and C, each with its title, a thumbnail and "1 polygon", "2 polygons",
   "3 polygons", in the order of FR-006.
2. **Given** an image was opened in the viewer and a draft was started but
   never closed, **When** the panel opens, **Then** that image is not
   listed (a draft is never remembered, `annotations/polygon-editor`
   FR-005).
3. **Given** the panel is open, **When** the user presses Escape or
   activates the images control again, **Then** the panel closes and focus
   is on the images control; a click outside the panel closes it too.
4. **Given** a phrase is in the field and its results are shown, **When**
   the panel opens and closes, **Then** the phrase, the results and the
   scroll position are unchanged and no search is made.
5. **Given** the device has no annotated image, **When** the user looks for
   them, **Then** they are told there are no images with polygons yet — how
   is FR-003 [NEEDS CLARIFICATION: Q1].

---

### User Story 2 — Open an annotated image from the panel (Priority: P1)

The user picks an image in the panel and the viewer opens with that image
and its polygons, whatever is in the search field and whether or not the
image is among the results.

**Why this priority:** the owner's clarification — choosing an image opens
the viewer with it; a list that opens nothing only half answers "where are
my polygons".

**Independent Test:** draw on an image found by "moon"; search "mars";
open the panel and choose the "moon" image; see the viewer with its
polygons; close it and see the "mars" results as they were.

**Acceptance Scenarios:**

1. **Given** the panel lists image A, **When** the user chooses A by click,
   tap, Enter or Space, **Then** the viewer of `annotations/polygon-editor`
   opens with A's image and every polygon of A exactly as it was left (its
   FR-015).
2. **Given** A is not among the current results (another phrase, the
   field empty, an error or empty state), **When** the user chooses A,
   **Then** the viewer opens the same way; no search is made and the
   field, the results and their scroll position stay as they were.
3. **Given** the viewer was opened from the panel, **When** the user draws,
   moves, rotates or deletes polygons, **Then** every rule of
   `annotations/polygon-editor` applies, and the panel shows A's new count
   the next time it is shown.
4. **Given** the viewer was opened from the panel, **When** it closes,
   **Then** focus goes where FR-015 says [NEEDS CLARIFICATION: Q4].
5. **Given** "moon" and "mars" were each used once, **When** the user opens
   an image from the panel, **Then** neither phrase gains a use
   (`search/query-history` FR-006 counts only images opened from a
   search's results).
6. **Given** A's image cannot be loaded (the library is unreachable, or no
   longer has the image), **When** the user chooses A, **Then** the viewer
   shows its error with "Try again" (`annotations/polygon-editor` FR-003);
   A's polygons stay remembered and A stays listed.

---

### User Story 3 — Keyboard, screen reader and a narrow screen (Priority: P2)

The control, the panel and the hand-off to the viewer work without a mouse,
are announced to a screen reader, and fit a 360 px wide phone.

**Why this priority:** the same promise as the rest of the search page
(`search/typeahead-results` FR-024, FR-025, FR-027); cheap now, costly to
retrofit.

**Independent Test:** with three annotated images, open the panel, move to
the second image, open it, close the viewer and close the panel with the
keyboard alone; repeat with a screen reader; repeat at 360 px wide.

**Acceptance Scenarios:**

1. **Given** focus is in the search field, **When** the user presses Tab,
   **Then** focus reaches "Clear history" (when shown) and then the images
   control; Enter or Space opens the panel with focus on its first item.
2. **Given** the panel is open, **When** the user presses Arrow Down / Up,
   Home or End, **Then** focus moves between the items; Enter or Space
   opens the focused image (User Story 2); Escape closes the panel and
   focus returns to the images control.
3. **Given** a screen reader is running, **When** the user reaches the
   images control, **Then** it is announced as "Images with polygons" with
   whether its panel is open; **When** the panel opens, **Then** its name
   and the number of images are announced once, and each item is announced
   with its title and its polygon count.
4. **Given** a 360 px wide screen, with and without "Clear history",
   **When** the page is shown and the panel opens, **Then** the field and
   both controls stay on one row, the panel fits the width, and nothing
   scrolls sideways.

---

### User Story 4 — Signed in: the account's images (Priority: P2)

A signed-in user sees every image of their account that has polygons,
including images annotated on another device and never opened on this
one, and can open each of them.

**Why this priority:** this is where the panel is most needed — the user
cannot find those images by memory of this device's searches; but it only
matters once the user signs in.

**Independent Test:** sign in on two devices; draw on image D on the first;
on the second, open the panel after the change arrives (`sync/user-data`
FR-009); see D with its title and count; open it and see its polygons;
sign out and see none of the account's images.

**Acceptance Scenarios:**

1. **Given** the device is signed in and image D was annotated only on
   another device, **When** the change has arrived, **Then** the panel
   lists D, and choosing D opens the viewer with D's polygons.
2. **Given** the user signed out, **When** the panel opens, **Then** it
   lists none of the account's images (`sync/user-data` FR-021) — only
   what the device holds without an account, if anything.
3. **Given** the session expired, **When** the panel opens, **Then** it
   shows no image of that account (`sync/user-data` FR-017), only images
   annotated on the device since then.
4. **Given** the panel is open, **When** a change from another device or
   tab adds an image, removes the last polygon of one or changes a count,
   **Then** the list shows it within 1 s of the page knowing it, without
   moving focus off the item the user is on (FR-011).
5. **Given** an image waits on the device because the account is over its
   quota (`sync/user-data` FR-027), **When** the panel opens, **Then** that
   image is listed like any other.

---

### User Story 5 — Offline (Priority: P3, depends on `platform/pwa`)

Once `platform/pwa` ships, the app starts and works offline. The panel
still lists every annotated image; the ones whose larger image is saved on
the device open and can be edited, the others say they need a connection.

**Why this priority:** `platform/pwa` is Approved but not merged; this
story applies only once it is. Its saved-image rules (its FR-006, FR-011,
FR-012, FR-028) decide what can open offline.

**Independent Test:** with `platform/pwa` built, open image A in the viewer
online (its larger image is saved), annotate image B on another device or
never open it here; go offline; open the panel; open A and draw; open B and
read the "needs a connection" message.

**Acceptance Scenarios:**

1. **Given** the device is offline and A's larger image is saved, **When**
   the user chooses A, **Then** the viewer opens and every action works
   (`platform/pwa` FR-006).
2. **Given** the device is offline and B's larger image is not saved,
   **When** the panel shows B and the user chooses it, **Then** the viewer
   shows its error with wording that says it needs a connection, and
   nothing is retried while offline (`platform/pwa` FR-012); how B looks in
   the list before it is chosen is FR-019 [NEEDS CLARIFICATION: Q8].
3. **Given** a thumbnail is not saved on the device, **When** the panel is
   shown offline, **Then** that item shows the thumbnail placeholder; the
   item can still be chosen.

---

### User Story 6 — The first page stays still (Priority: P2)

The prebuilt search page of `platform/prerender` is the same for every
visitor. The images control must not make it jump when the app takes over,
and must not tell anyone whether this device has annotated images.

**Why this priority:** `platform/prerender` promises no layout shift at
takeover (its FR-008, SC-003) and no personal data in the delivered page
(its FR-005); a new control on the same row breaks both unless its space
and its state are handled from the start.

**Independent Test:** on the prerender measuring profile, open the search
page on a device with annotated images and on one without; compare the
delivered pages and the position of the field, "Clear history" and the
images control before and after takeover.

**Acceptance Scenarios:**

1. **Given** a first visit, **When** the prebuilt page is shown, **Then**
   the images control's space is already reserved at its final size, and
   when the app takes over and learns the device's images nothing outside
   that space moves (FR-024).
2. **Given** a device with annotated images and one without, **When** the
   page is delivered, **Then** both get the same page, with nothing that
   tells whether there are annotated images or how many (FR-025).
3. **Given** the page is shown but the app is not usable yet, **When** the
   user activates the images control (if it is drawn), **Then** nothing
   opens — no empty or wrong panel — until the app knows the device's
   images (FR-025).

---

### Edge Cases

- **The last polygon of an image is deleted** — Delete, "remove all", in a
  viewer opened from the panel or from the results, in another tab, or on
  another device after sync → the image is no longer listed; if the panel
  is open it leaves the list within 1 s of the page knowing it; focus moves
  to the next item, or to the previous one when it was the last, or to the
  images control when none remain (FR-011).
- **The last annotated image goes while the panel is open** → the panel
  shows its empty state (FR-009); the images control follows FR-003.
- **The page has not yet learned the device's polygons or the account's
  session** (just after takeover; signed in, before the session is known)
  → the panel shows its loading state and never says "no images" before it
  knows (FR-009).
- **The saved polygons are unreadable** → discarded silently
  (`annotations/polygon-editor` FR-017); the panel shows its empty state.
- **An image has no title** (annotated before titles were kept, or its
  title was blank) → FR-008 [NEEDS CLARIFICATION: Q5].
- **A very long title** → cut to fit the item; the full title is in the
  item's accessible name.
- **Two images have the same title** → both are listed; the thumbnail and
  the count tell them apart.
- **A thumbnail fails to load, or the image has none** → a neutral
  placeholder of the same size; the item can still be chosen
  (as `search/typeahead-results` FR-016 for rows).
- **The library no longer has an image** → the image stays listed with a
  placeholder; choosing it shows the viewer's error (User Story 2,
  scenario 6); its polygons stay remembered.
- **Many images** — the device has no limit of its own; a signed-in
  account holds up to 500 and more may wait over the quota
  (`sync/user-data` FR-027) → the panel stays within the window, scrolls
  inside itself and stays smooth (FR-010) [NEEDS CLARIFICATION: Q6].
- **The suggestion panel is open when the images control is activated** →
  the suggestions close; only one of the two panels is open at a time.
- **The panel is open and the user starts typing in the field** → the
  panel closes when focus leaves it (FR-020); typing searches as usual.
- **A search is loading, failed or found nothing** → the panel and the
  viewer opened from it work the same; the search state is untouched.
- **The window is resized or rotated with the panel open** → the panel
  re-fits the window; the focused item keeps focus.
- **"Reduce motion" is on** → the panel opens and closes without
  animation.
- **The app is not usable yet** (prebuilt page) → User Story 6, scenario 3.

## Requirements _(mandatory)_

### Functional Requirements

**The images control**

- **FR-001**: The search page MUST show a control named "Images with
  polygons" next to the "Clear history" control of `search/query-history`
  FR-020, on the same row as the search field and outside the area the
  suggestion panel covers. Its accessible name MUST be "Images with
  polygons", and it MUST expose whether its panel is open.
- **FR-002**: The control's position MUST NOT change when "Clear history"
  appears or disappears, when the app learns whether there are annotated
  images, or when their number changes.
- **FR-003**: When the device has no annotated image, the control MUST
  tell the user so — [NEEDS CLARIFICATION: Q1 — the control always shown
  and usable with an empty panel, shown with a count, hidden until there
  is an image, or shown disabled].

**The images panel**

- **FR-004**: Activating the control MUST open the images panel;
  activating it again, Escape, and a click outside the panel MUST close
  it. Opening it MUST close the suggestion panel. Opening or closing it
  MUST NOT change the field, the results or their scroll position, and
  MUST NOT start a search.
- **FR-005**: The panel's form and place on the page — [NEEDS
  CLARIFICATION: Q2 — a panel under the control row over the page, a
  dialog in the middle of the screen, or a side sheet].
- **FR-006**: The panel MUST list every annotated image the page knows —
  each image with at least one polygon — exactly once, and no image
  without polygons, in an order [NEEDS CLARIFICATION: Q3 — most recently
  changed first, by title, or by number of polygons].
- **FR-007**: Each item MUST show the image's title, a thumbnail of the
  image and its number of polygons as "1 polygon" or "N polygons". The
  thumbnail MUST reserve its space before it loads and fall back to a
  neutral placeholder of the same size when it fails or there is none.
  Whether the thumbnail also shows the image's polygons — [NEEDS
  CLARIFICATION: Q7].
- **FR-008**: A title too long for the item MUST be cut to fit, with the
  full title in the item's accessible name. An image without a known
  title MUST be shown as [NEEDS CLARIFICATION: Q5].
- **FR-009**: The panel MUST render exactly one of: loading (while the
  page has not yet learned the device's polygons or, signed in, the
  account's session), empty (a message that there are no images with
  polygons yet and that polygons are drawn in an image opened from the
  results), or the list. It MUST NOT show the empty state before it knows
  the device has no annotated image.
- **FR-010**: The panel MUST stay within the window and scroll inside
  itself when its items do not fit, without scrolling the page behind it;
  the number of items present on screen MUST stay bounded by what is
  visible plus a small buffer, whatever the number of annotated images,
  and thumbnails MUST load only when near the visible part. How many
  images the panel offers at once — [NEEDS CLARIFICATION: Q6].
- **FR-011**: While open, the panel MUST show changes to the annotated
  images — an image gaining its first polygon, losing its last one, a
  count changing, a change from another tab or device — within 1 s of the
  page knowing them. When the focused item leaves the list, focus MUST
  move to the next item, or to the previous one when it was the last, or
  to the images control when none remain.

**Opening an image**

- **FR-012**: Choosing an item by click, tap, Enter or Space MUST open the
  viewer of `annotations/polygon-editor` for that image with every
  remembered polygon as it was left (its FR-015), with the image's area
  reserved at the image's own proportions before the image loads (its
  FR-002) — the proportions of every annotated image are known.
- **FR-013**: Opening an image from the panel MUST work whether or not the
  image is among the current results and whatever the state of the search
  (initial, loading, results, empty, error). It MUST NOT start a search,
  change the field, the results or their scroll position, and MUST NOT
  count as a use of any phrase (`search/query-history` FR-006).
- **FR-014**: In a viewer opened from the panel every requirement of
  `annotations/polygon-editor` and `sync/user-data` MUST hold unchanged.
- **FR-015**: After an image is chosen, the panel and the focus when the
  viewer closes — [NEEDS CLARIFICATION: Q4 — the panel closes and focus
  returns to the images control, or the panel stays open and focus
  returns to the chosen item, as `annotations/polygon-editor` FR-004
  returns focus to the element the viewer was opened from].
- **FR-016**: When the image cannot be loaded — the library unreachable or
  no longer holding it — the viewer MUST show its error with "Try again"
  (`annotations/polygon-editor` FR-003); the image's polygons MUST stay
  remembered and the image MUST stay listed.

**Accounts**

- **FR-017**: The panel MUST list exactly the annotated images the page
  shows under `sync/user-data`: signed out, the device's own; signed in,
  the account's, including images annotated on another device and never
  opened on this one, and images waiting over the quota (its FR-027);
  after the session expired, none of that account's (its FR-017); after
  signing out, none of the account's (its FR-021).
- **FR-018**: An image annotated on another device MUST be listed with
  its title and thumbnail and MUST open like any other (FR-012, FR-013).

**Offline** (applies once `platform/pwa` ships)

- **FR-019**: Offline, the panel MUST list the same images as online.
  Choosing an image whose larger image is saved on the device MUST open
  the viewer with every action working (`platform/pwa` FR-006); choosing
  one that is not saved MUST show the viewer's error with wording that it
  needs a connection, with no retry while offline (`platform/pwa`
  FR-012); a thumbnail that is not saved MUST show the placeholder. Whether
  an image that cannot open offline is marked in the list before it is
  chosen — [NEEDS CLARIFICATION: Q8]. The panel MUST NOT save images for
  offline use beyond what `platform/pwa` FR-011 saves.

**Keyboard, assistive technology and presentation**

- **FR-020**: The control MUST be reachable with Tab after the field and
  "Clear history". Enter or Space on it MUST open the panel with focus on
  the first item (on the panel's message when it is empty or loading);
  Arrow Down / Up MUST move between items, Home / End to the first and
  last; Enter or Space MUST open the focused image; Escape MUST close the
  panel and return focus to the control; focus leaving the panel MUST
  close it.
- **FR-021**: Assistive technology MUST be told the control's name and
  whether its panel is open; on opening, the panel's name ("Images with
  polygons") and its number of images once; for each item, its title and
  its polygon count; and, while it is open, a change in the number of
  images once per change.
- **FR-022**: From 360 px wide to desktop widths, the field, "Clear
  history" and the images control MUST stay on one row, the field MUST
  stay the widest of the three, the panel MUST fit within the window's
  width, and nothing MUST scroll sideways.
- **FR-023**: Colours MUST follow the system light/dark preference
  (`search/typeahead-results` FR-026); with "reduce motion" on, the panel
  MUST open and close without animation.

**The first page** (`platform/prerender`)

- **FR-024**: The prebuilt search page MUST reserve the images control's
  space from the first paint, at the size the control has once the app is
  usable, at every width; taking over the page and learning the device's
  annotated images MUST NOT move anything outside that space
  (`platform/prerender` FR-008, SC-003).
- **FR-025**: The delivered page MUST NOT tell whether the device has
  annotated images, or how many (`platform/prerender` FR-005); any state
  of the control that depends on them MUST appear only once the app is
  usable and knows them (`platform/prerender` FR-015). If the control is
  drawn before the app is usable, activating it MUST open nothing until
  then.

### Key Entities _(if the feature involves data)_

- **Annotated Image**: as in `annotations/polygon-editor` — an image of the
  library by its stable identity, its pixel width and height, and its
  Polygons; plus its title as `sync/user-data` keeps it, when known. This
  feature reads it; it adds no stored data of its own unless the plan
  needs more to show a thumbnail or open the viewer (Assumptions).
- **Images Panel item**: one Annotated Image as listed — its title, a
  thumbnail, its number of Polygons, and the time its polygons last
  changed (the latest change of any of its Polygons); derived, never
  stored.

## Success Criteria _(mandatory)_

- **SC-001**: From the search page, whatever the field holds, a user
  reaches the viewer of any annotated image with two activations (the
  control, then the item).
- **SC-002**: In 20 openings from the panel of an image that is not in the
  current results, 20 show the viewer with all of its polygons, and 0
  start a search or change the field, the results or their scroll
  position.
- **SC-003**: With 500 annotated images on the device, the panel shows its
  first items within 200 ms of the control being activated, and scrolling
  it keeps 95 % of frames under 16 ms. (Targets proposed by this draft —
  the owner confirms them with Q6.)
- **SC-004**: After the last polygon of an image is deleted — in a viewer
  on this device, or on another signed-in device once the change has
  arrived — the image is absent from the panel in 100 % of 20 trials,
  within 1 s when the panel is open.
- **SC-005**: The layout shift caused by takeover stays **0** on a device
  with annotated images and on one without (`platform/prerender` SC-003),
  and the delivered search page is byte-identical for both
  (`platform/prerender` SC-005).
- **SC-006**: Opening the panel, moving to an item, opening the viewer,
  closing it and closing the panel is completable with the keyboard alone;
  an automated accessibility audit with the panel open reports no
  "serious" or "critical" violation.
- **SC-007**: At 360 px wide, with and without "Clear history", nothing
  scrolls sideways with the panel open or closed.

## Assumptions

- Polygons are remembered per image by the image's stable identity, with
  the image's pixel size (`annotations/polygon-editor` FR-014, FR-023), so
  the viewer can reserve the image's area at its proportions before the
  image loads.
- The image's title is kept with its polygons and travels with the
  account (`sync/user-data` FR-007 names images by title), but images
  annotated before titles were kept may have none (Q5).
- **Today the remembered data is not enough to show a thumbnail or open
  the viewer for an image outside the current results**: the viewer opens
  from a result, which carries the image's thumbnail and larger image; an
  annotated image keeps only its identity, size and title. Whether the
  pictures are found again in the library by the image's identity or kept
  with the annotated image is a plan decision; either way it must also
  work for images annotated before this feature and for images that
  arrived from another device. If it changes what is kept, it touches the
  account's data too, so this feature needs a plan (`docs/CLAUDE.md` rule
  4).
- The same owner's request removed the sentence "Results appear as you
  type — no button, no Enter." from the search page's initial hint; that
  change lives in `search/typeahead-results` FR-018 and
  `platform/prerender` FR-001, not here. Searching from typing alone is
  unchanged.
- The owner first called the control a "search-history button" and then
  clarified that it shows images with polygons; it has nothing to do with
  the phrase history of `search/query-history`.
- One viewer is open at a time (`annotations/polygon-editor`); while it
  is open, the panel cannot be used.
- The interface is in English only.

## Out of Scope

- The phrase history — suggestions, removing phrases and "Clear history"
  stay as `search/query-history` defines them.
- Removing polygons or images from the panel; "remove all" stays in the
  viewer (`annotations/polygon-editor` FR-027).
- Searching, filtering or re-sorting the panel by the user; renaming
  images; labels or notes on images.
- An address of its own for the panel or for an image — the viewer has
  none (`platform/prerender` Assumptions).
- Prebuilding the panel or anything in it (`platform/prerender` FR-004,
  FR-005).
- Saving images for offline use because they are annotated — only what
  `platform/pwa` FR-011 saves.
- Exporting annotated images or their polygons.
- Other users' images; sharing a list of images.

## Open Questions

Each blocks `Approved`; the owner answers, the answer goes to
`handoff/decisions.md`.

- [ ] **Q1** — The control when there is no annotated image (FR-003,
      FR-025): (A) always shown and usable, no count; the panel says there
      are no images with polygons yet; it can then sit in the prebuilt
      page like the field, as it reveals nothing; (B) always shown, with
      the number of images as a small count that appears once the app
      knows it; (C) hidden until there is an image, its space reserved, as
      "Clear history" is today; (D) shown but disabled, its name saying
      there are none. Owner.
- [ ] **Q2** — The panel's form (FR-005): (A) a panel that drops down under
      the field's row over the page, like the suggestions, full width at
      360 px; (B) a dialog in the middle of the screen, full screen at
      360 px; (C) a side sheet from the edge. Owner.
- [ ] **Q3** — The order (FR-006): (A) the image whose polygons changed
      most recently first; (B) by title, A to Z; (C) the most polygons
      first. Owner.
- [ ] **Q4** — After choosing an image (FR-015): (A) the panel closes; when
      the viewer closes, focus is on the images control; (B) the panel
      stays open under the viewer; when the viewer closes, focus is back
      on the chosen item, ready for the next one. Owner.
- [ ] **Q5** — An image without a known title (FR-008): (A) "Untitled
      image"; (B) its title from the library once it can be fetched,
      "Untitled image" until then or when it cannot; (C) the library's
      identifier of the image. Owner.
- [ ] **Q6** — Many images (FR-010, SC-003): (A) all of them in one list
      that scrolls inside the panel; (B) the first 50, with "Show more";
      (C) only the 20 most recent, nothing else reachable. Also: are the
      SC-003 targets (first items in 200 ms with 500 images, 95 % of
      frames under 16 ms) right? Owner.
- [ ] **Q7** — The thumbnail (FR-007): (A) the library's thumbnail as in a
      result row; (B) the thumbnail with the image's polygons drawn over
      it, so the user sees where they are. Owner.
- [ ] **Q8** — Offline, an image that cannot open (FR-019, depends on
      `platform/pwa`): (A) listed and marked "Needs a connection"; choosing
      it shows the viewer's message; (B) listed unmarked; the viewer says
      it on opening; (C) not listed while offline. Owner.

## Related

- Plan: [./plan.md](./plan.md)
- ADRs: none yet
- Upstream: [`annotations/polygon-editor`](../polygon-editor/spec.md)
  (Annotated Image, FR-002, FR-003, FR-004, FR-005, FR-014, FR-015,
  FR-017, FR-027), [`search/query-history`](../../search/query-history/spec.md)
  (FR-006, FR-020), [`search/typeahead-results`](../../search/typeahead-results/spec.md)
  (FR-016, FR-018, FR-024 to FR-027), [`sync/user-data`](../../sync/user-data/spec.md)
  (FR-007, FR-009, FR-017, FR-021, FR-027)
- Interacts with: [`platform/prerender`](../../platform/prerender/spec.md)
  (FR-005, FR-008, FR-015, SC-003, SC-005),
  [`platform/pwa`](../../platform/pwa/spec.md) (FR-006, FR-011, FR-012,
  FR-028 — its spec is on branch `feat/platform-pwa` until it merges)
- Owner's words: `handoff/decisions.md`, 2026-12-06 (the hint and the
  images button)
