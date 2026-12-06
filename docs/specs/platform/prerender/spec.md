---
title: Prerender
domain: platform
status: Implemented
owner: '@reddnick'
created: 2026-12-04
updated: 2026-12-06
plan: ./plan.md
related-adrs: [ADR-0013]
supersedes: null
---

# Feature Specification: Prerender

> **Purpose:** **WHAT** users need and **WHY**. Technology-agnostic — no
> endpoints, tables, file paths, library names or code. Those go to
> [`plan.md`](./plan.md).
>
> **Angle:** performance of the first visit, without showing anyone's
> personal data and without changing any behaviour of the features on the
> page once the app is running.

## User Scenarios & Testing _(mandatory)_

The user is the same person as in `search/typeahead-results`: someone who
opens the app to search the NASA image library, possibly on a slow phone
on a slow connection. Today they see a blank page until the app has
downloaded, in four rounds, the parts needed to draw the search page.

Two moments matter in this spec:

- **shown** — the page is on screen and readable: the header, the search
  field and the initial hint. The page is a **prebuilt page**: built once
  per app version, the same for every visitor.
- **usable** — the app has taken over the page: typing in the field
  searches, rows can be opened, and every rule of the features on the page
  applies.

Before this feature the two moments are the same and late; after it,
"shown" comes as early as the page and its styles allow, and "usable"
comes no later than today.

### User Story 1 — The first page appears at once (Priority: P1)

The user opens the app for the first time on a slow mobile connection.
The search page appears almost as soon as the page itself arrives — the
title, the account area, the search field and the hint — instead of a
blank screen while the app loads.

**Why this priority:** it is the reason for the feature. The audit's
largest paint of 4.19 s is the worst number of the first visit, and every
other story only guards what this one changes.

**Independent Test:** on the audit's throttled mobile profile with an
empty cache, open the search page five times; record the largest paint and
the time until it is usable; compare with the same build without this
feature.

**Acceptance Scenarios:**

1. **Given** a first visit with an empty cache, **When** the user opens the
   search page, **Then** the header, the focused search field and the
   initial hint are shown before any of the app's scripts have run, and
   the largest paint is within the limit of SC-001.
2. **Given** the page is shown, **When** the app becomes usable, **Then**
   that happens within the limit of SC-002 — never later than without this
   feature.
3. **Given** the user opens the app's root address, **When** the page
   arrives, **Then** it is the same prebuilt search page, with no extra
   round trip before it (FR-003).
4. **Given** the user opens the privacy policy by its address, **When** the
   page arrives, **Then** its full text is shown before any script runs
   (FR-002).

---

### User Story 2 — The app takes over without a jump (Priority: P1)

The page is on screen and the user starts typing straight away. When the
app takes over, nothing on the page moves, flickers or blanks out; what
they typed is still there and is searched; the cursor stays where it was.

**Why this priority:** a page that is shown early but jumps, loses
keystrokes or steals focus when the app arrives is worse than a blank
screen: it invites the user to act and then punishes them. It ships with
User Story 1 or not at all.

**Independent Test:** on the throttled profile, open the page and type
"moon" as soon as the field is shown; record the page before and after the
app takes over; confirm the layout shift, the field's content, the focus
and that exactly one search for "moon" was made.

**Acceptance Scenarios:**

1. **Given** the page is shown and the user does nothing, **When** the app
   takes over, **Then** the page before and after is identical outside the
   account area, and the account area keeps its size (FR-008, FR-009).
2. **Given** the user typed "moon" before the app was usable, **When** the
   app takes over, **Then** "moon" is still in the field with the caret
   where the user left it, and it is searched once by the usual rules of
   `search/typeahead-results` (FR-010).
3. **Given** the user moved focus away from the field (for example to the
   header) before the app was usable, **When** the app takes over, **Then**
   focus stays where the user put it (FR-011).
4. **Given** the system is set to the dark colour scheme, **When** the page
   is shown, **Then** it is dark from the first paint; there is no flash of
   the light scheme before the app takes over (FR-006).

---

### User Story 3 — Personal state appears only once it is known (Priority: P1)

The prebuilt page is the same for everyone, so it knows nothing about the
user: not whether this device is signed in, not their history, not their
sync state. The user sees a neutral account area first, and their own
state appears as soon as the app has learned it — never someone else's,
never a wrong guess.

**Why this priority:** a prebuilt page that showed one person's email,
phrases or state to another would be a privacy failure; one that showed a
signed-in user as "not signed in" for a moment would be a correctness
failure (and is forbidden offline by `platform/pwa` FR-022).

**Independent Test:** sign in on a device and build some history; open the
page; record what the account area shows before and after the app takes
over; inspect the delivered page for the email and the phrases; repeat
signed out and on a second device and compare the delivered pages.

**Acceptance Scenarios:**

1. **Given** any visitor, signed in or not, **When** the page is delivered,
   **Then** it is identical for every visitor and contains no email, no
   phrase, no polygon, no sync state and no sign-in state (FR-005).
2. **Given** the device is signed in, **When** the page is shown, **Then**
   the account area shows the neutral "checking" state, of fixed size, not
   "Sign in" and not an email; once the app knows the session, it shows the
   email (`auth/accounts` FR-009) without moving anything outside the
   account area (FR-014).
3. **Given** the device is not signed in, **When** the app learns it,
   **Then** the account area changes from "checking" to the sign-in and
   sign-up offer, without moving anything outside it.
4. **Given** the user has a history and the field is focused and empty,
   **When** the app becomes usable, **Then** the recent phrases are
   suggested as `search/query-history` User Story 2 scenario 7 specifies —
   not before, and over the page rather than pushing it down (FR-015).
5. **Given** the device is signed in, **When** the sync state is known,
   **Then** it appears where `sync/user-data` FR-020 places it, within
   space reserved for it, and never before the app is usable.

---

### User Story 4 — Without scripts, or when the app fails to load (Priority: P2)

A visitor with scripts disabled, or whose connection drops after the page
arrived but before the app did, still sees a coherent page: the privacy
policy is readable in full, and the search page says plainly that it
cannot search, instead of offering a field that silently does nothing.

**Why this priority:** rare for this audience, but a prebuilt page makes
the failure visible where a blank page used to make it obvious; it must
explain itself.

**Independent Test:** disable scripts and open the search page and the
privacy policy; then, with scripts on, block the app's scripts and open
the search page; confirm the messages.

**Acceptance Scenarios:**

1. **Given** scripts are disabled, **When** the user opens the privacy
   policy, **Then** its full text is readable and its links to other
   prebuilt pages work.
2. **Given** scripts are disabled, **When** the user opens the search
   page, **Then** the page is shown as built — the header, the search field
   and the initial hint — and the list area also says that searching needs
   scripts to be enabled (FR-017).
3. **Given** scripts are enabled but the app never becomes usable (its
   scripts fail or hang), **When** 10 s have passed since the page was
   shown, **Then** the page says "The app could not load" and offers a
   "Reload" control that reloads the page (FR-013).
4. **Given** scripts are enabled and the app becomes usable within 10 s of
   the page being shown, **When** the user uses the page, **Then** the
   message of FR-013 is never shown.

---

### User Story 5 — Offline start and new versions still work (Priority: P2)

Once `platform/pwa` ships, the app starts from the device and works
offline. A start from the device draws the app of the version on the
device itself — prebuilt pages are used only for pages that come from the
network _(changed 2026-12-06)_ — with the same promises: nothing personal
before it is known, no jump. A new version never shows its page on top of
the old app, or the other way round.

**Why this priority:** `platform/pwa` is Approved but not built; whichever
of the two ships second must keep the other's promises. It matters only
once both exist.

**Independent Test:** with both features built, complete one visit while
signed in; go offline; restart the browser; open the app; record the
account area from first paint to usable; then publish a new version, apply
it, and confirm the page and the app that takes over are of the same
version.

**Acceptance Scenarios:**

1. _(changed 2026-12-06)_ **Given** the device completed one visit and is
   offline, **When** the app is opened, **Then** the search page of the
   version on the device is drawn by the app from the device — not a
   prebuilt page — and becomes usable within `platform/pwa` SC-003, and
   the privacy policy is available too (`platform/pwa` FR-002).
2. **Given** the device was signed in and starts offline, **When** the
   page is shown and the app takes over, **Then** the account area goes
   from "checking" to the account with the sync state "waiting — offline"
   (`platform/pwa` FR-022) and never shows "not signed in" in between.
3. **Given** a new version is published, **When** the app is next started,
   **Then** the page shown and the app that takes over are both of the
   same version — never the page of one and the app of the other
   (FR-018, FR-019).
4. **Given** a repeat visit of an unchanged version, **When** the app is
   opened, **Then** `platform/pwa` SC-001 (usable within 1 s, nothing of
   the app downloaded) still holds.

---

### Edge Cases

- **The user clicks a row or a link before the app is usable** → there
  are no rows before the app is usable (the initial state has none); a
  link to another prebuilt page (the privacy policy) works as a plain
  link; the account control is not active until the sign-in state is
  known, as today.
- **The user types, then clears the field, before the app is usable** →
  the empty field is kept; no search is made; the initial state stays.
- **The user types a phrase shorter than the minimum before the app is
  usable** → once usable, the minimum-length hint of
  `search/typeahead-results` FR-004 appears; no search.
- **The user presses Enter or pastes before the app is usable** → Enter
  does nothing (there is no search button, `search/typeahead-results`
  FR-001); pasted text is kept like typed text (FR-010).
- **The field is focused and empty at takeover, and the user has a
  history** → the recent phrases are suggested over the page (User Story
  3, scenario 4); nothing below moves.
- **A new version is published between the page arriving and the app's
  scripts arriving** (no `platform/pwa` yet) → the page and the app do not
  match; the user sees either a working page of one version or a single
  clean reload — never a broken, doubled or half-styled page (FR-018).
- **The session expired while the page was cached** → the page carries no
  session state, so it cannot be stale; the account area shows "checking",
  then the state `auth/accounts` and `sync/user-data` FR-017 define.
- **The account service is unreachable** → the page is shown and becomes
  usable as usual; the account area follows `auth/accounts` (service
  unavailable) after "checking"; search is not delayed by it.
- **The image library is unreachable** → the page is shown and becomes
  usable; the first search shows the error state of
  `search/typeahead-results` as today.
- **A narrow screen (360 px)** → the prebuilt page is laid out for the
  width from the first paint, with no horizontal scroll
  (`search/typeahead-results` FR-025), and takeover changes nothing.
- **"Reduce motion" is on** → no animation is played at takeover.
- **An address that is not prebuilt** (an account form, an unknown
  address) → the app loads as it does today; this feature changes nothing
  there.
- **A screen reader is running** → the prebuilt page is announced
  correctly as soon as it is shown (title, field label, hint); takeover
  does not announce the page a second time.
- **Opened in a private window, or with storage blocked** → the prebuilt
  page is the same; personal state is whatever the app finds, as today.

## Requirements _(mandatory)_

### Functional Requirements

**What is prebuilt**

- **FR-001** _(changed 2026-12-06)_: The search page in its initial state
  — the header with the app's title and the account area, the search field
  with focus and its label, and the initial hint of
  `search/typeahead-results` FR-018 — MUST be delivered already built, so
  that it is shown before any of the app's scripts run. The initial hint
  is the title "Search the NASA image library" alone; the prebuilt page
  MUST NOT carry the sentence "Results appear as you type — no button, no
  Enter." (owner, 2026-12-06: "I would remove that"). The prebuilt page
  MUST also show the "Images with polygons" control of
  `annotations/annotated-images` at its final size and place, the same for
  every visitor — it carries no count and no state (that spec's FR-003,
  FR-024, FR-025) (changed 2026-12-06).
- **FR-002**: The privacy policy page (`auth/accounts` FR-023) MUST be
  delivered already built, with its full text.
- **FR-003**: Opening the app's root address MUST deliver the prebuilt
  search page itself — not a redirect to another address first, and not a
  page that loads as without this feature — so there is no extra round
  trip before it. If the search page keeps an address of its own after
  audit item 7 ("remove the router"), that address MUST deliver the same
  prebuilt page. (resolved 2026-12-05, Q8 A)
- **FR-004**: Exactly two pages MUST be prebuilt: the search page (FR-001)
  and the privacy policy (FR-002). Every other page — the sign-in and
  sign-up forms, the account area, the image viewer and any page that
  shows account data — MUST NOT be prebuilt and loads as it does without
  this feature. (resolved 2026-12-05, Q2 A)
- **FR-005**: A prebuilt page MUST be identical for every visitor and
  device, and MUST NOT contain any personal data: no phrase, history,
  email, sign-in state, sync state, polygon, saved result or offline
  state. It MUST be built without access to any account or any device's
  data.
- **FR-006**: A prebuilt page MUST follow the system light/dark preference
  (`search/typeahead-results` FR-026) from the first paint, before any
  script runs.
- **FR-007**: Text on a prebuilt page SHOULD be readable at the first
  paint — never invisible while waiting for a font.

**Taking over the page**

- **FR-008**: When the app becomes usable, nothing on the page outside the
  account area MUST move, change size, flicker, blank out or be drawn
  twice; the initial state after takeover MUST look the same as before it.
- **FR-009**: The account area MUST reserve its space from the first
  paint, and changes inside it (checking, signed out, signed in with an
  email, sync state) MUST NOT move anything outside it.
- **FR-010**: Text typed or pasted into the search field before the app
  is usable MUST be kept, with the caret and selection, and once usable
  MUST be handled exactly as if it had been typed then — searched under
  the pause threshold and minimum length of `search/typeahead-results`
  FR-003 and FR-004, once. The field MUST accept input from the moment it
  is shown; it is never disabled or read-only while the app loads.
  (resolved 2026-12-05, Q3 A)
- **FR-011**: The search field MUST have focus when the page is shown
  (`search/typeahead-results` User Story 1). Taking over MUST NOT move
  focus: if the user moved it before the app was usable, it stays where
  they put it.
- **FR-012**: The app MUST become usable no later than the same build
  without this feature (SC-002); building the page in advance MUST NOT
  delay the first search.
- **FR-013**: If the app has not become usable **10 s** after the page was
  shown, the page MUST show the message "The app could not load" with a
  "Reload" control that reloads the page. If the app becomes usable within
  10 s, the message MUST NOT appear. (resolved 2026-12-05, Q5 A) The
  message appears in the list area, where the scripts-disabled message of
  FR-017 sits, so nothing else moves; if the app becomes usable after it
  appeared, it goes away by itself (changed 2026-12-05).
  The message is required on the search page only; the privacy policy
  stays fully readable without the app and shows none. On both prebuilt
  pages, after the same 10 s, the account area stops showing "checking":
  its spinner stops and it reads "Account unavailable" — the app's own
  words for an account state it cannot learn — in its text and its
  accessible name, in the same space; once the app arrives, the account
  area shows what the app learns. (changed 2026-12-06)
- **FR-014**: Until the sign-in state is known, the account area MUST
  show a neutral "checking" state of fixed size — the space reserved by
  FR-009 — as it does today: never "not signed in" or the sign-in offer,
  never an email. (resolved 2026-12-05, Q1 A) When the app has not
  arrived 10 s after the page was shown, "checking" gives way to "Account
  unavailable" (FR-013). (changed 2026-12-06)

**Personal state**

- **FR-015**: History suggestions, the sync state and the offline
  indicator (`platform/pwa` FR-019) MUST appear only once the app is
  usable and knows them, and MUST appear over the page or in space
  reserved for them — never pushing the page's content.
- **FR-016**: Personal state MUST NOT appear later than it does without
  this feature.

**Without scripts**

- **FR-017**: With scripts disabled, the privacy policy MUST be readable in
  full, and the search page MUST be shown as built (FR-001) — the header,
  the search field and the initial hint — plus a message in the list area
  that searching needs scripts to be enabled. (resolved 2026-12-05, Q4 A)

**Versions and offline start**

- **FR-018**: The prebuilt page and the app that takes over it MUST always
  be of the same version. If they are not, the user MUST get either a
  working page of one version or a single reload to the current one —
  never a broken, doubled or half-styled page.
- **FR-019** _(changed 2026-12-06)_: Once `platform/pwa` ships, a page
  that comes from the network MUST still be the prebuilt page, with every
  requirement of this spec. A start from the device — offline, or a repeat
  visit the device answers — MUST draw the app of the version on the
  device itself instead of a prebuilt page, keeping this spec's promises
  once the app is drawn: nothing personal before it is known (FR-005,
  FR-015) and no jump. A newly applied version MUST bring its own pages
  and app with it, never one version's page with another's app
  (`platform/pwa` FR-016, FR-017).
- **FR-020**: Once usable, every feature on the page MUST behave exactly as
  its own spec says; this feature changes only what is seen before that
  moment.

### Key Entities _(if the feature involves data)_

- **Prebuilt Page**: one public page in its initial state, built once per
  App Version and the same for every visitor; the search page and the
  privacy policy (FR-001, FR-002, FR-004). Holds no personal data
  (FR-005).
- **App Version**: as in `platform/pwa` — one published build; a Prebuilt
  Page belongs to exactly one, and is only taken over by the app of the
  same one (FR-018).
- **Personal State**: everything that depends on the visitor or the device
  — sign-in state and email (`auth/accounts`), sync state
  (`sync/user-data`), history (`search/query-history`), polygons
  (`annotations/polygon-editor`), connection state (`platform/pwa`). Never
  part of a Prebuilt Page; known only after the app runs (FR-014, FR-015).
- **Takeover**: the moment the app makes the shown page usable; it must
  keep the page as it is, with what the user typed and where focus is
  (FR-008 to FR-011).

## Success Criteria _(mandatory)_

All timings are measured on the audit's throttled mobile profile, the
profile of the 4.19 s measurement of 2026-12-04 _(changed 2026-12-06:
written out here, so a black-box measurement uses the same one)_:

- a Pixel 7 class phone: its screen size, pixel density and browser
  identification;
- the processor slowed down 4 times;
- a slow 4G connection: 562.5 ms round trip, 1 474.56 kbit/s down,
  675 kbit/s up;
- a fresh browser for every run, so nothing is cached: the first visit;
- the image library answering every search in 700 ms, and the account
  service unreachable;
- the production build, served compressed from the local machine, as a
  static host would serve it;
- the median of 5 runs, compared with the same version built without this
  feature.

- **SC-001**: The largest paint of the search page is at most **1.8 s**.
  (target set 2026-12-04, Q6 A)
- **SC-002**: The search field becomes usable (typing searches) within
  **3.0 s**, and no more than 5 % later than the same build without this
  feature. (target set 2026-12-04, Q6 A)
- **SC-003**: The cumulative layout shift from opening the page until it
  is usable is at most **0.02**, and the shift caused by takeover itself
  is **0**. (target set 2026-12-04, Q6 A)
- **SC-004**: The page's performance score stays at 90 or above
  (`search/typeahead-results` SC-007), and an automated accessibility
  audit of the page as shown, before takeover, reports no "serious" or
  "critical" violations.
- **SC-005**: The delivered search and privacy pages are byte-identical
  for a signed-in visitor with a history, a signed-out visitor and a
  second device; a scripted search of them for personal data and for any
  sign-in or sync state finds nothing — the test account's email, its
  phrases, "Not signed in", "Sign in", "Sign up", "Sign out", the account
  being unavailable, and every sync status word. Two texts are not
  states and are expected: the neutral "checking sign-in" that FR-014
  requires, and the privacy policy's own text that FR-002 requires. The
  source of the inline start-up script is not searched either: it is the
  same for every visitor and carries no visitor's state (its fallback
  wording for FR-013/FR-014 is not a state until the 10 s have passed).
  _(changed 2026-12-06: the "checking" state and the policy text are
  excluded, which the earlier "any sign-in or sync wording" did not
  allow; the inline script source is excluded, owner: "Clarify SC-005")_
- **SC-006**: In 20 attempts of typing "moon" as soon as the field is
  shown, 100 % keep "moon" in the field after takeover and make exactly
  one search for it; 0 attempts move focus away from where the user put
  it.
- **SC-007**: In 20 loads of a signed-in device, 0 show "not signed in" or
  the sign-in offer at any moment, and the email appears no later than
  without this feature.
- **SC-008**: With scripts disabled, the privacy policy is readable in full
  and the search page shows the FR-017 message, in Chrome, Edge, Firefox
  and Safari (the browsers of `platform/pwa` FR-020).
- **SC-009** _(changed 2026-12-06)_: Once `platform/pwa` ships, its
  SC-001 (repeat visit usable within 1 s) and SC-003 (offline start within
  2 s) hold for starts from the device, which draw the app rather than a
  prebuilt page, and in 20 offline starts of a signed-in device, 0 show
  "not signed in".

## Assumptions

- **The other audit items run separately.** The owner chose eight
  improvements on 2026-12-04: preloading the lazy parts of the app (which
  alone cut the largest paint from 4.19 s to 2.54 s in the audit), keeping
  developer tools out of production, prefetching, lazy dialogs, warming up
  connections, the layout shift during scrolling, removing the router, and
  this one. The owner chose to build the others first, measure, and then
  decide on this one (Q7 A, 2026-12-04).
- **Measured 2026-12-05, after audit items 1–6**, on the audit's profile:
  largest paint **2.80 s**, usable **2.80 s**, layout shift **0**. The
  largest paint is still above SC-001's 1.8 s target because 223 kB of
  the app's code arrive at 2.4 s on that link; only a page that is shown
  before that code arrives can meet it, which is why this feature goes
  ahead (owner, 2026-12-05: "Yes, finish the spec and do it").
- **An earlier preloading step must be revisited.** The `modulepreload`
  post-build step on branch `perf/lcp-waterfall`, which marks the app's
  code for early download, must be revisited once this feature's own
  preloading of that code exists.
- **Item 7, "remove the router", was dropped** _(changed 2026-12-05)_: the
  owner kept the router ("Keep the router", 2026-12-05), so the search page
  keeps its own address and the privacy policy keeps its own. The root
  address and the search page's own address both deliver the same
  prebuilt search page (FR-003, Q8 A).
- The search page's initial state needs nothing from the image library or
  the account service: its text is fixed per version, so it can be built
  in advance.
- The sign-in state cannot be known before the app runs: the session is
  not readable by scripts (`auth/accounts` FR-020) and is checked with the
  account service; the history and polygons are stored on each device.
  That is why the prebuilt page shows "checking" (FR-014).
- Today, while the sign-in state is being checked, the account area
  already shows a disabled "checking" control; FR-014 keeps that state,
  only earlier.
- The image viewer opens from a row and has no address of its own, so it
  is never a first page.
- Public deployment is postponed (`HANDOFF.md`, 2026-12-03); the targets
  are measured on a production build served from the local machine, as in
  the audit. Whatever later serves the app must deliver the prebuilt pages
  for their addresses.
- The interface is in English only; one prebuilt page per address.
- The measuring method of SC-001 to SC-003 (median of 5 runs, empty
  cache) is a proposal of this draft; the exact profile, copied from the
  audit, is written out under Success Criteria (changed 2026-12-06).

## Out of Scope

- Building pages per visitor or per request on a server; this feature
  builds pages once per version only.
- Prebuilt pages of search results (a page for "moon") or of images —
  results depend on the phrase, and a phrase in the address needs URL
  sync, a separate extra.
- Search engine visibility, link previews for sharing, or any other reason
  to prebuild than the first visit's speed — the owner asks only for
  performance.
- Prebuilding the account area or any page with account data (FR-004).
- Searching, opening the viewer or drawing without scripts — only the
  message of FR-017.
- The other seven audit improvements; each runs separately.
- Changing what the features on the page do once usable (FR-020).
- Making the app start offline — `platform/pwa`.

## Open Questions

Each blocks `Approved`; the owner answers, the answer goes to `HANDOFF.md`
→ Decisions.

- [x] **Q1** — Resolved 2026-12-05, A (owner: "Neutral
      «checking»"). Was: Account area before the sign-in state is
      known: (A) a neutral "checking" state of fixed size, as today; (B)
      the sign-in offer, corrected once a session is found; (C) nothing,
      the area hidden until known. → FR-014, User Story 3. Owner.
- [x] **Q2** — Resolved 2026-12-05, A (owner: "Only the privacy
      policy"). Was: Which pages are prebuilt besides the search
      page: (A) the privacy policy only; (B) the privacy policy and the
      empty sign-in and sign-up forms; (C) none — the search page only. →
      FR-002, FR-004. Owner.
- [x] **Q3** — Resolved 2026-12-05, A (owner: "Save and search"). Was:
      Typing before the app is usable: (A) the field accepts it, keeps it,
      and the phrase is searched once the app takes over; (B) the field is
      shown but does not accept input until usable; (C) it accepts input,
      but what was typed is discarded at takeover. → FR-010, User Story 2.
      Owner.
- [x] **Q4** — Resolved 2026-12-05, A (owner: "Page + message").
      Was: The search page with scripts disabled: (A) the page as shown,
      plus a message in the list area that searching needs scripts; (B)
      the message only, the field hidden; (C) nothing special. → FR-017.
      Owner.
- [x] **Q5** — Resolved 2026-12-05, A (owner: "After 10 s «didn't
      load — Reload»"). Was: The app never becomes usable
      (scripts fail or hang): (A) after 10 s, a message "The app could not
      load" with "Reload"; (B) a message only when a script fails to load,
      no time limit; (C) nothing. → FR-013. Owner.
- [x] **Q6** — Resolved 2026-12-04, A (owner: "LCP ≤ 1.8 s, ready ≤ 3 s, CLS ≤ 0.02"). Was: Targets on the audit's profile: (A) largest paint ≤ 1.8 s,
      usable ≤ 3.0 s, layout shift ≤ 0.02 and 0 from takeover; (B)
      largest paint ≤ 2.5 s, usable no later than without the feature,
      layout shift ≤ 0.1; (C) relative only — largest paint at least 50 %
      below the measured baseline. → SC-001 to SC-003. Owner.
- [x] **Q7** — Resolved 2026-12-04, A (owner: "1–7 first, then a measurement and the question"); Q1–Q5 and Q8 wait for that measurement. Measured 2026-12-05 after items 1–6: LCP 2.80 s (target 1.8 s not met), usable 2.80 s, CLS 0 — owner: "Yes, finish the spec and do it". Was: The baseline, given items 1–7: (A) build items 1–7 first,
      measure, and ask again if the largest paint already meets SC-001;
      (B) build this feature regardless; (C) drop it automatically if
      SC-001 is already met. → Assumptions. Owner.
- [x] **Q8** — Resolved 2026-12-05, A (owner: "The prerendered search
      page straight away"). Was: The root address: (A) it shows the prebuilt
      search page itself, with the address the app uses for search settled
      by item 7; (B) it sends the browser on to the search page's own
      address first (one more round trip); (C) only the search page's own
      address is prebuilt; the root address loads as today. → FR-003.
      Owner.

## Related

- Plan: [./plan.md](./plan.md) (Implemented) · Tasks: [./tasks.md](./tasks.md) (In progress)
- ADRs: [ADR-0013](../../../adr/0013-build-time-prerender-with-hydration.md)
  (build-time prerender with hydration)
- Wraps: [`search/typeahead-results`](../../search/typeahead-results/spec.md)
  (FR-001, FR-003, FR-004, FR-018, FR-025, FR-026, SC-007),
  [`search/query-history`](../../search/query-history/spec.md) (User
  Story 2), [`auth/accounts`](../../auth/accounts/spec.md) (FR-009,
  FR-020, FR-023), [`sync/user-data`](../../sync/user-data/spec.md)
  (FR-017, FR-020),
  [`annotations/annotated-images`](../../annotations/annotated-images/spec.md)
  (FR-003, FR-024, FR-025; changed 2026-12-06)
- Interacts with: [`platform/pwa`](../pwa/spec.md) (FR-002, FR-016,
  FR-017, FR-019, FR-020, FR-022, SC-001, SC-003)
- Owner's words: `HANDOFF.md` → Decisions, 2026-12-04 (the eight audit
  improvements), 2026-12-05 (go-ahead after measuring; Q1–Q5 and Q8);
  `HANDOFF.md` → Done, 2026-12-04 (the audit's numbers)
