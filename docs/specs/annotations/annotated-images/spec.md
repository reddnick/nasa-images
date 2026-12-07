---
title: Annotated Images
domain: annotations
status: Implemented
owner: '@reddnick'
created: 2026-12-06
updated: 2026-12-07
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
5. **Given** the device has no annotated image, **When** the user
   activates "Images with polygons" — always shown, with no count — **Then**
   the panel opens and says there are no images with polygons yet (FR-003,
   FR-009; Q1, 2026-12-06).
6. **Given** a polygon on B was moved after every change on A and C,
   **When** the panel opens, **Then** B is listed first; the image whose
   polygons changed longest ago is last (FR-006; Q3, 2026-12-06).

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
   **Then** the panel is still open and focus is back on the chosen item,
   ready for the next image; if that image lost its last polygon in the
   viewer, focus moves as FR-011 says (FR-015; Q4, 2026-12-06).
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

With `platform/pwa` the app starts and works offline. The panel
still lists every annotated image; the ones whose larger image is saved on
the device open and can be edited, the others say they need a connection.

**Why this priority:** offline use is rarer than online use, and
`platform/pwa` already decides what can open offline through its
saved-image rules (its FR-006, FR-011, FR-012, FR-028); this story only
makes the panel honest about it.

**Independent Test:** open image A in the viewer
online (its larger image is saved), annotate image B on another device or
never open it here; go offline; open the panel; open A and draw; open B and
read the "needs a connection" message.

**Acceptance Scenarios:**

1. **Given** the device is offline and A's larger image is saved, **When**
   the user chooses A, **Then** the viewer opens and every action works
   (`platform/pwa` FR-006).
2. **Given** the device is offline and B's larger image is not saved,
   **When** the panel opens, **Then** B is listed with the mark "Needs a
   connection"; **When** the user chooses B, **Then** the viewer says the
   image is not available offline and offers "Try again", B's polygons are
   kept, and nothing is retried while the device reports itself offline
   (`platform/pwa` FR-012, User Story 2 scenario 5) (FR-019; Q8,
   2026-12-06).
3. **Given** a thumbnail is not saved on the device, **When** the panel is
   shown offline, **Then** that item shows the existing thumbnail
   placeholder with wording that says it needs a connection
   (`platform/pwa` FR-012); the item can still be chosen.
4. **Given** B is marked "Needs a connection", **When** the connection
   returns, **Then** the mark goes within 1 s (as `platform/pwa` FR-019)
   and B opens as online.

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
   the images control is already drawn at its final size and place, the
   same for every visitor, and when the app takes over and learns the
   device's images nothing on the page moves (FR-024).
2. **Given** a device with annotated images and one without, **When** the
   page is delivered, **Then** both get the same page, with nothing that
   tells whether there are annotated images or how many (FR-025).
3. **Given** the page is shown but the app is not usable yet, **When** the
   user activates the images control, **Then** nothing opens — no empty or
   wrong panel — until the app is usable and knows the device's images
   (FR-025).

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
  title was blank) → it reads "Untitled image" until its title is fetched
  from the library together with its thumbnail, and stays "Untitled image"
  when that fails — also offline (FR-008; Q5, 2026-12-06). _(changed
  2026-12-07)_ A saved title that is empty or only spaces is no title, not
  unreadable data: the image and its polygons are kept (owner, 2026-12-07:
  "Treat \"\" as a missing title").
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
  (`sync/user-data` FR-027) → one list that scrolls inside the panel,
  stays within the window and stays smooth (FR-010, SC-003; Q6,
  2026-12-06).
- **Two images whose polygons last changed at the same moment** → ordered
  by title, A to Z (FR-006).
- **Only a polygon of an image is deleted** → the image keeps its place,
  ordered by its remaining polygons' latest change (FR-006).
- **The suggestion panel is open when the images control is activated** →
  the suggestions close; only one of the two panels is open at a time.
- **The panel is open and the user starts typing in the field** → the
  panel closes when focus leaves it (FR-020); typing searches as usual.
- **The panel is open under a viewer opened from it** → it stays open and
  unchanged in place; it shows the viewer's changes once the viewer closes
  (FR-011, FR-015).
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
- **FR-003** _(resolved 2026-12-06, Q1 A)_: The control MUST always be
  shown and usable, whether or not the device has annotated images, and
  MUST NOT show a count or any other sign of how many there are. With no
  annotated image, it opens the panel's empty state (FR-009).

**The images panel**

- **FR-004**: Activating the control MUST open the images panel;
  activating it again, Escape, and a click outside the panel MUST close
  it. Opening it MUST close the suggestion panel. Opening or closing it
  MUST NOT change the field, the results or their scroll position, and
  MUST NOT start a search.
- **FR-005** _(resolved 2026-12-06, Q2 A)_: The panel MUST drop down
  directly under the row of the search field, over the page — like the
  suggestion panel of `search/query-history` — without pushing anything on
  the page down. At 360 px wide it MUST span the full width of the page's
  content.
- **FR-006**: The panel MUST list every annotated image the page knows —
  each image with at least one polygon — exactly once, and no image
  without polygons. _(resolved 2026-12-06, Q3 A)_ The image whose polygons
  changed most recently MUST come first: an image's time is the latest
  moment one of its current polygons was closed, moved or rotated — so
  deleting a polygon does not move an image up; images with the same time
  are ordered by title, A to Z (both rules confirmed by the owner
  2026-12-06).
- **FR-007**: Each item MUST show the image's title, a thumbnail of the
  image and its number of polygons as "1 polygon" or "N polygons". The
  thumbnail MUST reserve its space before it loads and fall back to a
  neutral placeholder of the same size when it fails or there is none.
  _(resolved 2026-12-06, Q7 A)_ The thumbnail MUST be the library's
  thumbnail of the image, as in a result row (`search/typeahead-results`
  FR-022), with no polygons drawn over it.
- **FR-008**: A title too long for the item MUST be cut to fit, with the
  full title in the item's accessible name. _(resolved 2026-12-06, Q5
  B)_ An image without a known title MUST show its title from the library,
  fetched together with its thumbnail; until it arrives, and when it
  cannot be fetched, the item MUST read "Untitled image".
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
  and thumbnails MUST load only when near the visible part. _(resolved
  2026-12-06, Q6 A)_ Every annotated image MUST be in one list that
  scrolls inside the panel — no "Show more", no cap.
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
- **FR-015** _(resolved 2026-12-06, Q4 B)_: Choosing an image MUST leave
  the panel open under the viewer. When the viewer closes, focus MUST
  return to the chosen item (`annotations/polygon-editor` FR-004: focus
  returns to the element the viewer was opened from); if that image no
  longer has polygons, focus moves as FR-011 says.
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

**Offline** (`platform/pwa`)

- **FR-019** _(resolved 2026-12-06, Q8 A; changed 2026-12-07)_: Offline, the panel MUST list
  the same images as online. Choosing an image whose larger image is saved
  on the device MUST open the viewer with every action working
  (`platform/pwa` FR-006). An image whose larger image is not saved MUST
  be listed with the mark "Needs a connection"; choosing it MUST open the
  viewer, which — as `platform/pwa` FR-012 requires of "an image or
  thumbnail that is not saved" — shows "the existing placeholder or viewer
  error, with wording that says it needs a connection", with "Try again"
  and the polygons kept (`platform/pwa` User Story 2 scenario 5); "no
  request MUST be retried while the device reports itself offline" (its
  FR-012). A thumbnail that is not saved MUST show the existing
  placeholder with the same wording. The marks MUST go within 1 s of the
  connection returning (as `platform/pwa` FR-019). The panel MUST NOT save
  images for offline use beyond what `platform/pwa` FR-011 saves.
  _(changed 2026-12-07)_ An image opened from the panel counts as opened
  in the viewer: its larger image MUST be saved for offline use exactly as
  `platform/pwa` FR-011 saves a result's (owner, 2026-12-07: "Yes, save
  it"); showing the panel saves nothing.

**Keyboard, assistive technology and presentation**

- **FR-020**: The control MUST be reachable with Tab after the field and
  "Clear history". Enter or Space on it MUST open the panel with focus on
  the first item (on the panel's message when it is empty or loading);
  Arrow Down / Up MUST move between items, Home / End to the first and
  last; Enter or Space MUST open the focused image; Escape MUST close the
  panel and return focus to the control; focus leaving the panel MUST
  close it — except into a viewer opened from it (FR-015).
- **FR-021**: Assistive technology MUST be told the control's name and
  whether its panel is open; on opening, the panel's name ("Images with
  polygons") and its number of images once; for each item, its title and
  its polygon count, and "Needs a connection" when it is marked (FR-019);
  and, while it is open, a change in the number of images once per
  change.
- **FR-022**: From 360 px wide to desktop widths, the field, "Clear
  history" and the images control MUST stay on one row, the field MUST
  stay the widest of the three, the panel MUST fit within the window's
  width, and nothing MUST scroll sideways.
- **FR-023**: Colours MUST follow the system light/dark preference
  (`search/typeahead-results` FR-026); with "reduce motion" on, the panel
  MUST open and close without animation.

**The first page** (`platform/prerender`)

- **FR-024**: The prebuilt search page MUST show the images control from
  the first paint, at the size and place it has once the app is usable, at
  every width — it is the same for every visitor (FR-003); taking over the
  page and learning the device's annotated images MUST NOT move or change
  it or anything else (`platform/prerender` FR-008, SC-003).
- **FR-025**: The delivered page MUST NOT tell whether the device has
  annotated images, or how many (`platform/prerender` FR-005); the panel
  and its contents appear only once the app is usable and knows them
  (`platform/prerender` FR-015). Activating the control before the app is
  usable MUST open nothing.

### Key Entities _(if the feature involves data)_

- **Annotated Image**: as in `annotations/polygon-editor` — an image of the
  library by its stable identity, its pixel width and height, and its
  Polygons; plus its title as `sync/user-data` keeps it, when known. This
  feature reads it; it adds no stored data of its own unless the plan
  needs more to show a thumbnail or open the viewer (Assumptions).
- **Images Panel item**: one Annotated Image as listed — its title, a
  thumbnail, its number of Polygons, and the time its polygons last
  changed (the latest close, move or rotation of any of its current
  Polygons, FR-006); derived, never stored.

## Success Criteria _(mandatory)_

- **SC-001**: From the search page, whatever the field holds, a user
  reaches the viewer of any annotated image with two activations (the
  control, then the item).
- **SC-002**: In 20 openings from the panel of an image that is not in the
  current results, 20 show the viewer with all of its polygons, and 0
  start a search or change the field, the results or their scroll
  position.
- **SC-003** _(changed 2026-12-07)_: With 500 annotated images on the
  device, the panel shows its first items within 200 ms of the control
  being activated, and scrolling it keeps 95 % of frames under 16 ms.
  (Targets confirmed by the owner 2026-12-06, Q6.) The frame target is
  measured as no dropped frame while scrolling the whole list plus the
  page's own work per frame well under one frame, as
  `annotations/polygon-editor` SC-004 is: frame intervals read off an
  automated browser jitter around one frame even with nothing to do
  (owner, 2026-12-07: "Accept"). Measured 2026-12-07 on the built app
  with 500 images, two runs each: first items in 13–14 ms (median) on a
  desktop and 19–35 ms with the processor slowed four times (first
  opening 14–51 ms); scrolling the whole list, 0 of 239 frames dropped,
  1.4–2.1 ms of the page's own work per frame on the desktop and
  2.3–4.4 ms slowed four times.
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
  annotated before titles were kept may have none; they take the
  library's title (FR-008, Q5).
- **Today the remembered data is not enough to show a thumbnail or open
  the viewer for an image outside the current results**: the viewer opens
  from a result, which carries the image's thumbnail and larger image; an
  annotated image keeps only its identity, size and title. The owner's
  answer to Q5 (the title fetched from the library with the thumbnail)
  points at finding the image again in the library by its identity; the
  plan decides, and whether a fetched title is then kept with the image.
  Either way it must also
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

All eight answered by the owner on 2026-12-06, each the recommended
option (`handoff/decisions.md`). Approved by the owner on 2026-12-06,
together with the two ordering rules of FR-006 ("Approved, together with
those rules").

- [x] **Q1** — Resolved 2026-12-06, A (owner: "Always shown, no
      count"). Was: the control when there is no annotated image — (A)
      always shown and usable, no count, the panel says there are none;
      (B) always shown with a count; (C) hidden until there is an image,
      space reserved; (D) shown disabled. → FR-003, FR-024, FR-025, User
      Story 1 scenario 5.
- [x] **Q2** — Resolved 2026-12-06, A (owner: "Dropdown under the
      field"). Was: the panel's form — (A) drops down under the field's
      row over the page, full width at 360 px; (B) a dialog in the middle;
      (C) a side sheet. → FR-005.
- [x] **Q3** — Resolved 2026-12-06, A (owner: "Most recent changes
      first"). Was: the order — (A) the image whose polygons changed most
      recently first; (B) by title; (C) most polygons first. → FR-006,
      User Story 1 scenario 6.
- [x] **Q4** — Resolved 2026-12-06, B (owner: "Panel stays, focus on the
      item"). Was: after choosing an image — (A) the panel closes, focus
      to the control when the viewer closes; (B) the panel stays open,
      focus back on the chosen item. → FR-015, FR-020, User Story 2
      scenario 4.
- [x] **Q5** — Resolved 2026-12-06, B (owner: "Title from the NASA
      library" — fetched with the thumbnail, "Untitled image" until then
      or on failure). Was: an image without a known title — (A) "Untitled
      image"; (B) the library's title once fetched; (C) the library's
      identifier. → FR-008.
- [x] **Q6** — Resolved 2026-12-06, A (owner: "One scrolling list"; the
      SC-003 targets as proposed). Was: many images — (A) one list that
      scrolls inside the panel; (B) the first 50 and "Show more"; (C) only
      the 20 most recent. → FR-010, SC-003.
- [x] **Q7** — Resolved 2026-12-06, A (owner: "The library's
      thumbnail"). Was: the thumbnail — (A) the library's thumbnail as in
      a result row; (B) with the polygons drawn over it. → FR-007.
- [x] **Q8** — Resolved 2026-12-06, A (owner: "Listed with a 'Needs a
      connection' mark"). Was: offline, an image that cannot open — (A)
      listed and marked "Needs a connection"; (B) listed unmarked; (C) not
      listed. → FR-019, User Story 5.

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
  FR-019, FR-028; User Story 2 scenario 5)
- Owner's words: `handoff/decisions.md`, 2026-12-06 (the hint and the
  images button)
