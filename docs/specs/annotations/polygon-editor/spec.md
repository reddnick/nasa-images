---
title: Polygon Editor
domain: annotations
status: Implemented
owner: '@reddnick'
created: 2026-12-03
updated: 2026-12-07
plan: ./plan.md
related-adrs: [ADR-0002, ADR-0003]
supersedes: null
---

# Feature Specification: Polygon Editor

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).

## User Scenarios & Testing _(mandatory)_

The user has found an image in the search results and wants to mark
regions on it — the way one outlines craters on a photo of the Moon. The
marks belong to that image: close the viewer, open the same image later,
and they are still there, in the same places, whatever the window size.

### User Story 1 — See the image (Priority: P1)

Activating a result opens a viewer over the search page with the image as
large as the window allows, its title, and a close control. The space for
the image is reserved before it loads, so nothing jumps. Closing returns
the user to the list exactly where they were.

**Why this priority:** presenting the chosen image is what the viewer is
for; every other story happens inside this viewer.

**Independent Test:** open a result, see the image fill the available
area at its true proportions; press Escape; see the list unchanged and the
same row focused.

**Acceptance Scenarios:**

1. **Given** results are shown, **When** the user activates a row, **Then**
   a viewer opens showing that result's image at the largest size that fits
   the window while keeping its proportions, with the title.
2. **Given** the viewer is opening, **When** the image has not loaded yet,
   **Then** the area the image will occupy is already reserved at the right
   proportions and shows a loading state; when the image arrives it fills
   that area without any shift.
3. **Given** the image fails to load, **When** the failure is known,
   **Then** the viewer shows an error with a "Try again" action, and
   existing polygons for that image are not lost.
4. **Given** the viewer is open, **When** the user presses Escape, clicks
   the close control or clicks outside the viewer, **Then** the viewer
   closes and focus returns to the row it was opened from. While a polygon
   is being drawn, the first Escape only discards the draft (User Story 2,
   scenario 5) and the second closes the viewer _(changed 2026-12-03)_.
5. **Given** the viewer is open, **When** the user presses Tab repeatedly,
   **Then** focus stays within the viewer.

---

### User Story 2 — Draw polygons (Priority: P1)

The user clicks points on the image; a line follows the pointer from the
last point; clicking the first point again closes the shape. Each new
polygon gets its own colour from a palette, is filled translucently, has a
thin outline and a dot on each vertex. The reference look is three such
shapes on one photo: a yellow triangle, a green quadrilateral and a blue
octagon. Several polygons can be drawn on one image.

**Why this priority:** the central requirement of the feature; without it
there is nothing to store, move or rotate.

**Independent Test:** draw a triangle, a quadrilateral and an octagon on
one image as in the reference; see three differently coloured shapes with
vertex dots; close and reopen the viewer; see the same three shapes.

**Acceptance Scenarios:**

1. **Given** the image is shown, **When** the user clicks a point on it,
   **Then** a vertex dot appears there and a line follows the pointer from
   it.
2. **Given** two or more vertices are placed, **When** the pointer moves,
   **Then** the outline from the last vertex to the pointer and a
   translucent preview of the fill update continuously.
3. **Given** three or more vertices are placed, **When** the user clicks
   the first vertex, double-clicks, or presses Enter, **Then** the polygon
   closes, gets the next palette colour and is remembered for this image.
4. **Given** fewer than three vertices are placed, **When** the user
   double-clicks or presses Enter, **Then** nothing closes and a hint says
   three points are needed; **When** the user then adds the next vertex,
   **Then** the hint goes away _(changed 2026-12-03)_. The same refusal and
   hint follow a click on — or within the close tolerance of — the first
   vertex when exactly two vertices are placed; no vertex is added
   _(changed 2026-12-04)_.
5. **Given** a polygon is being drawn, **When** the user presses Escape,
   **Then** the draft is discarded, remembered polygons are untouched and
   the viewer stays open; a second Escape closes it _(changed 2026-12-03)_.
6. **Given** one polygon is closed, **When** the user clicks on an empty
   part of the image, **Then** a new polygon starts with the next colour.
7. **Given** three polygons are remembered for an image, **When** the user
   closes the viewer and opens the same image again, **Then** all three are
   shown exactly as they were left.
8. **Given** the viewer was opened from a different search for the same
   image, **When** it opens, **Then** the same polygons are shown — they
   belong to the image, not to the search.
9. **Given** a single vertex is placed, **When** the user clicks close to
   it (but not so close that the click is ignored), **Then** a second
   vertex is added — clicking the first vertex closes a polygon only from
   three vertices _(changed 2026-12-03)_; with two vertices that click is
   refused with the hint of scenario 4 _(changed 2026-12-04)_.

---

### User Story 3 — Move a polygon (Priority: P1)

The user presses on a polygon and drags; the whole shape follows the
pointer and stays where it is released.

**Why this priority:** repositioning a polygon by drag and drop is a
core requirement of the editor.

**Independent Test:** draw a polygon, drag it 100 px to the right, release;
close and reopen; it is at the new place.

**Acceptance Scenarios:**

1. **Given** a closed polygon, **When** the user presses inside it and
   drags, **Then** the whole polygon follows the pointer with its shape and
   rotation unchanged.
2. **Given** a polygon is being dragged, **When** the user releases,
   **Then** the new position is remembered for this image.
3. **Given** a polygon is being dragged towards the edge, **When** any part
   of it would leave the image, **Then** it stops at the edge so that the
   whole polygon stays within the image.
4. **Given** two polygons overlap, **When** the user presses inside the
   overlap, **Then** the one drawn last (on top) is the one that moves.
5. **Given** a polygon is being drawn, **When** the user presses inside an
   existing polygon, **Then** a vertex is added to the draft — drawing takes
   precedence over moving until the draft is closed or discarded.

---

### User Story 4 — Rotate a polygon (Priority: P1)

A selected polygon shows a rotation handle above its centre; dragging the
handle turns the shape around that centre. The centre does not move.

**Why this priority:** rotating a polygon around its centre is a core
requirement of the editor.

**Independent Test:** draw a triangle, select it, drag the handle a quarter
turn; the triangle is turned and its centre is at the same place; close
and reopen; it is still turned.

**Acceptance Scenarios:**

1. **Given** a polygon is selected, **When** the user drags its rotation
   handle, **Then** the polygon turns around its centre following the
   pointer's angle, and the current angle is shown while dragging.
2. **Given** a polygon is being rotated, **When** the user releases,
   **Then** the new angle is remembered and the centre is where it was
   before, within a pixel.
3. **Given** a polygon is being rotated with Shift held, **When** the
   pointer moves, **Then** the angle snaps to multiples of 15°.
4. **Given** the image is not square, **When** a polygon is rotated,
   **Then** its shape is not distorted — a square stays a square at every
   angle.

---

### User Story 5 — Polygons stay in place when the image resizes (Priority: P1)

The user resizes the window or turns the device; the image grows or
shrinks; every polygon keeps covering the same part of the image.

**Why this priority:** keeping the polygons' proportions when the screen
is resized is a core requirement, and the most frequently botched one.

**Independent Test:** draw a polygon around a crater at 1 280 px window
width; resize to 600 px; the polygon still outlines the same crater; rotate
the device; same.

**Acceptance Scenarios:**

1. **Given** polygons are shown, **When** the window is resized, **Then**
   the image is re-fitted and each vertex stays over the same point of the
   image, within a pixel of the displayed size.
2. **Given** a rotated polygon on a non-square image, **When** the window
   is resized, **Then** the polygon's angle and proportions are unchanged.
3. **Given** polygons were drawn on a wide window, **When** the same image
   is opened on a narrow phone, **Then** the polygons are in the same
   places on the image, at the smaller size.
4. **Given** a polygon is being drawn or dragged, **When** the window is
   resized, **Then** the draft or drag continues with the vertices still
   over the same points of the image.

---

### User Story 6 — Select and delete (Priority: P2)

The user clicks a polygon to select it (it is drawn with a stronger
outline and shows its rotation handle), presses Delete to remove it, or
removes every polygon of the image at once.

**Why this priority:** required to correct mistakes; not a core requirement,
but without it a wrong polygon is permanent.

**Independent Test:** draw two polygons, click one, press Delete; one is
left; choose "remove all", confirm; none is left; reopen; none.

**Acceptance Scenarios:**

1. **Given** polygons are shown, **When** the user clicks inside one,
   **Then** it becomes selected, shown with a stronger outline and the
   rotation handle; any previous selection is cleared.
2. **Given** a polygon is selected, **When** the user presses Delete or
   Backspace or activates the "delete" control, **Then** it is removed from
   the image and from memory.
3. **Given** polygons are shown, **When** the user clicks on an empty part
   of the image, **Then** a new draft starts and the selection is cleared.
4. **Given** polygons are shown, **When** the user chooses "remove all"
   and confirms, **Then** the image has no polygons, also after reopening.

---

### User Story 7 — Touch and keyboard (Priority: P3)

Everything above works with a finger on a phone or tablet, and a selected
polygon can be nudged and turned with the keyboard.

**Why this priority:** part of a professional UI; the pointer model makes
touch nearly free, keyboard nudging is a small addition.

**Independent Test:** on a touch device draw, move and rotate a polygon;
with the keyboard select a polygon, nudge it with arrows, turn it with
bracket keys.

**Acceptance Scenarios:**

1. **Given** a touch device, **When** the user taps points, drags inside a
   polygon, and drags the handle, **Then** drawing, moving and rotating
   behave as with a mouse, and the page does not scroll while the finger is
   on the image.
2. **Given** a polygon is selected, **When** the user presses an arrow key,
   **Then** the polygon moves by one image pixel (ten with Shift); `[` and
   `]` turn it by 1° (15° with Shift); changes are remembered on key
   release.
3. **Given** the viewer is open, **When** the user presses Tab, **Then**
   the drawing area, the delete and remove-all controls and the close
   control are reachable in that order.

---

### Edge Cases

- The result has no larger image than its thumbnail → the thumbnail is
  shown at its proportions; drawing still works.
- The shown size of the image has no dimensions, but another size of the
  same picture (often only the preview) has them (about 2 of 400 sampled
  results) → those proportions are known; the area is reserved at them and
  nothing shifts when the image loads (FR-002, changed 2026-12-03).
- No size of the image has dimensions before loading → the area is
  reserved at a default 4:3 and corrected once the image loads; polygons
  drawn after that are unaffected.
- The image is very large (original photographs can exceed 8 000 px) → a
  size suited to the window is shown; polygon positions still refer to the
  image's own pixels, so the choice of displayed size never moves them.
- Two clicks land within the minimum distance of each other → the second
  is ignored; a click within the close tolerance of the first vertex closes
  the polygon once it has three vertices; with two vertices it adds nothing
  and shows the three-points hint (changed 2026-12-04); with one vertex it
  adds a vertex like any other click (changed 2026-12-03).
- Vertices are placed in a line (collinear) or the outline crosses itself
  → allowed; the polygon closes as drawn, and one with no area turns
  around the mean of its vertices (FR-020).
- A polygon is dragged entirely outside the image → prevented by User
  Story 3 scenario 3; a rotation that would push a vertex outside the image
  is allowed, as the centre stays inside; a later move then follows FR-019
  (no further out, no jump back in).
- The limits are reached → a hint explains them; the controls that would
  exceed them are disabled.
- The viewer is open and the image's data is removed from the results (new
  search) → the viewer keeps working on the data it opened with.
- The user has "reduce motion" enabled → no animated opening or closing.
- The window is narrower than 360 px → the viewer is full-screen; the
  image fits the width.
- The saved polygons are unreadable (corrupted or from an older version) →
  discarded silently; the viewer opens with none.

## Requirements _(mandatory)_

### Functional Requirements

**Viewing**

- **FR-001**: Activating a result MUST open a viewer over the current page
  showing that result's image at the largest size that fits the window
  while keeping its proportions, with the image's title and a close control.
- **FR-002** _(changed 2026-12-03)_: The viewer MUST reserve the image's
  area from its known proportions before the image loads, show a loading
  state in it, and replace it without any layout shift. Proportions are
  known when the source gives dimensions for any size of the same picture —
  the preview included — not only for the size the viewer shows; unknown
  proportions fall back to 4:3 until the image loads.
- **FR-003**: If the image fails to load, the viewer MUST show an error
  with a "Try again" action; polygons of that image MUST remain remembered.
- **FR-004** _(changed 2026-12-03)_: The viewer MUST close on Escape, on
  the close control and on a click outside it; focus MUST return to the
  element it was opened from; keyboard focus MUST stay inside the viewer
  while open. The one exception to Escape: while a polygon is being drawn,
  the first Escape discards the draft (FR-009) and only the next one closes
  the viewer.
- **FR-005**: Closing the viewer MUST discard a polygon still being drawn
  and keep every closed polygon.

**Drawing**

- **FR-006**: A click or tap on the image MUST add a vertex to the current
  draft; after the first vertex a line MUST follow the pointer, and after
  the second a translucent preview of the fill MUST be shown.
- **FR-007** _(changed 2026-12-03, 2026-12-04)_: A draft of at least three
  vertices MUST close into a polygon on a click within 8 screen pixels of
  its first vertex, on a double-click, or on Enter. With fewer than three
  vertices a double-click or Enter MUST be refused with a visible hint,
  which MUST go away when the next vertex is added. With exactly two
  vertices a click within 8 screen pixels of the first vertex MUST add
  nothing and show the same hint _(changed 2026-12-04)_; with a single
  vertex such a click is an ordinary click that adds a vertex (FR-008 still
  applies).
- **FR-008**: A click within 4 screen pixels of the previous vertex MUST
  be ignored.
- **FR-009** _(changed 2026-12-03)_: Escape MUST discard the current draft
  and leave the viewer open; a second Escape closes it (FR-004).
- **FR-010**: Each closed polygon MUST get the next colour of a palette of
  at least 6 distinct colours (yellow, green and blue first, as in the reference look),
  with a translucent fill, a thin solid outline and a filled dot on every
  vertex.
- **FR-011**: An image MUST hold at most 20 polygons, and a polygon at
  most 50 vertices; at a limit the viewer MUST explain it and refuse
  further additions.
- **FR-012**: While a draft is open, presses inside existing polygons MUST
  add vertices, not move polygons.

**Remembering**

- **FR-013**: A polygon MUST be remembered for its image the moment it
  closes; its position MUST be remembered when a move ends; its angle when
  a rotation ends. Intermediate positions during a move or rotation MUST
  NOT be remembered.
- **FR-014**: Polygons MUST be keyed by the image's stable identity, so the
  same image shows the same polygons whichever search it was opened from.
- **FR-015**: Reopening the viewer for an image MUST show every remembered
  polygon exactly as it was left — vertices, colour, angle, order.
- **FR-016**: Remembered polygons MUST survive a reload and a browser
  restart on the same device and browser profile.
- **FR-017** _(changed 2026-12-07)_: Unreadable or outdated saved polygons
  MUST be discarded silently; the viewer MUST open with none and keep
  working. A saved image title that is empty or only spaces is not
  unreadable: it counts as no title, and the image and its polygons are
  kept (owner, 2026-12-07, `annotations/annotated-images`).

**Moving**

- **FR-018**: Pressing inside a closed polygon and dragging MUST move the
  whole polygon with the pointer, keeping its shape and angle; when several
  polygons contain the press point, the one drawn last MUST move.
- **FR-019**: A move MUST be limited so that every vertex stays within the
  image. When a rotation has already left a vertex outside, a move MUST NOT
  take any vertex further outside than it was when the move began, and
  otherwise goes exactly as far as asked — it never pulls the polygon back
  inside with a jump (changed 2026-12-04).

**Rotating**

- **FR-020**: A selected polygon MUST show a rotation handle above its
  centre, or below its centre when there is no room for the handle above
  it inside the image (changed 2026-12-04); dragging the handle MUST turn
  the polygon around its centre, defined as the centre of its area,
  following the pointer's angle. A polygon with no area (collinear
  vertices, or an outline whose crossing parts cancel out) turns around
  the mean of its vertices (changed 2026-12-04).
- **FR-021**: During rotation the current angle MUST be shown; holding
  Shift MUST snap the angle to multiples of 15°.
- **FR-022**: Rotation MUST NOT distort the polygon on images of any
  proportions, and MUST NOT move its centre.

**Proportions**

- **FR-023**: Polygon geometry MUST be defined in the image's own pixels,
  independent of the displayed size, so any display size shows each vertex
  over the same point of the image.
- **FR-024**: When the displayed image size changes (window resize, device
  rotation, different device), the polygons MUST be redrawn at the new size
  with no distortion of shape or angle, within one displayed pixel.
- **FR-025**: Hit-testing for selection, moving and the rotation handle
  MUST use a tolerance in displayed pixels (at least 8), so small polygons
  stay usable on a small display.

**Selecting and deleting**

- **FR-026**: A click inside a closed polygon (when no draft is open) MUST
  select it; a selected polygon MUST be visibly distinct and show its
  rotation handle, with its outline and handle drawn above every other
  polygon while its fill keeps its place in the stacking order (changed
  2026-12-04); a click on an empty area MUST clear the selection and
  start a draft.
- **FR-027**: Delete, Backspace and a "delete" control MUST remove the
  selected polygon; a "remove all" control MUST remove every polygon of
  the image after a confirmation.

**Rendering and feedback**

- **FR-028**: Drawing, moving and rotating MUST render smoothly (SC-004)
  and crisply on high-density displays.
- **FR-029** _(changed 2026-12-04, 2026-12-07)_: The viewer MUST show a
  short hint of the available actions (add points, close, move, rotate,
  delete) that does not cover the image. It MUST name every way to close a
  polygon — Enter, a double-click, the first point — and say that a closed
  polygon is saved at once. While a polygon is being drawn, the hint MUST
  say instead what ends the draft: with fewer than three vertices, that at
  least three are needed and Escape discards it; from three, that Enter or
  the first point finishes it and Escape discards it. A hint about a limit
  or a refused close (FR-007, FR-011) takes the place of either until it
  clears; the actions stay in the image's accessible name.
- **FR-030**: Touch MUST work for every pointer action, and the page MUST
  NOT scroll while a finger is on the image.
- **FR-031**: A selected polygon SHOULD be movable with the arrow keys (one
  image pixel, ten with Shift) and turnable with `[` / `]` (1°, 15° with
  Shift).
- **FR-032**: The viewer MUST be announced to assistive technology as a
  dialog with the image's title, and the number of polygons on the image
  MUST be announced when it changes.

### Key Entities _(if the feature involves data)_

- **Annotated Image**: an image of the library, identified by its stable
  identity, with its pixel width and height; owns an ordered set of
  Polygons.
- **Polygon**: an ordered list of at least three Vertices in image pixels,
  a colour from the palette, an angle of rotation around its centre, and
  the order in which it was drawn; belongs to exactly one Annotated Image.
- **Vertex**: a point in image pixels.
- **Draft**: the polygon being drawn — its vertices so far and the pointer
  position; never remembered; at most one at a time.
- **Selection**: which polygon, if any, is selected in the open viewer;
  not remembered.

## Success Criteria _(mandatory)_

- **SC-001**: Drawing the three shapes of the reference look on one
  image takes a first-time user under 30 seconds after reading the hint.
- **SC-002**: Closing and reopening the viewer shows every polygon with
  each vertex within one image pixel of where it was left.
- **SC-003**: Resizing the window from 1 280 px to 600 px wide keeps every
  vertex over the same point of the image within one displayed pixel,
  including rotated polygons on non-square images.
- **SC-004**: While dragging or rotating, 95 % of frames render in under
  16 ms with 20 polygons of 50 vertices on the image.
- **SC-005**: After any rotation, the polygon's centre is within one image
  pixel of where it was before.
- **SC-006**: Reloading the page keeps every polygon of every image.
- **SC-007**: Every pointer action also works with touch on a phone-sized
  window; the viewer passes an automated accessibility audit with no
  "serious" or "critical" violation; the viewer can be opened, a polygon
  selected, nudged, rotated and deleted, and the viewer closed, with the
  keyboard alone.
- **SC-008**: The viewer opens with the image area already at its final
  size — no layout shift measured after opening.

## Assumptions

- Each result carries at least one image and, for 99 of 100 sampled
  results, its pixel dimensions; the viewer prefers a mid-sized image
  suited to the window over the original.
- The image is displayed as a picture and the polygons are drawn over it
  as a separate layer; drawing on a canvas is a plan decision and does not
  change what the user sees.
- Polygons are flat shapes with a rotation; scaling and per-vertex editing
  after closing are not required.
- Images in the library are public; what the user draws is private to
  their browser until accounts exist (tier 2).
- One viewer is open at a time.

## Out of Scope

- Editing a vertex of a closed polygon, adding or removing vertices after
  closing.
- Scaling or mirroring a polygon.
- Undo / redo.
- Naming, labelling or commenting polygons; choosing a colour by hand.
- Freehand or shape tools (rectangle, ellipse).
- Exporting the annotated image as a file — a later feature (needs the
  image available for compositing).
- Synchronising polygons across devices or accounts — tier 2
  (`sync/user-data`).
- Zooming or panning the image inside the viewer.
- Multi-selection and grouping of polygons.

## Open Questions

None. The eight proposed defaults were accepted by the owner on 2026-12-03
("all defaults OK") — `HANDOFF.md` → Decisions.

## Related

- Plan: [./plan.md](./plan.md)
- ADRs: [ADR-0002](../../../adr/0002-ngrx-store-over-signal-store.md)
- Upstream: [`search/typeahead-results`](../../search/typeahead-results/spec.md)
  (FR-023 row activation, image dimensions in Result)
- Downstream: `sync/user-data` (tier 2)
